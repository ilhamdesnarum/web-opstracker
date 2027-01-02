import React, { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue } from 'react';
import ReactDOM from 'react-dom';
import XLSX from 'xlsx-js-style';
import { toBlob } from 'html-to-image';
import { supabase } from '../supabaseClient';
import { toProperCase, standardizeDate } from '../utils';

import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';
import PantauTimModal from './PantauTimModal';
import ManagePetugasModal from './ManagePetugasModal';
import { logActivity } from '../services/activityLogService';

// Helper: Format tanggal YYYY-MM-DD
const formatDateToYMD = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Helper: Parse format tanggal fleksibel (DD/MM/YY, DD/MM/YYYY, YYYY-MM-DD, ISO)
const parseAnyDate = (dateStr) => {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (!s || s === '-' || s === 'null' || s === 'undefined') return null;

  // DD/MM/YY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmy) {
    let y = parseInt(dmy[3], 10);
    if (y < 100) y += 2000;
    const m = parseInt(dmy[2], 10) - 1;
    const d = parseInt(dmy[1], 10);
    return new Date(y, m, d);
  }

  // YYYY-MM-DD
  const ymd = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (ymd) {
    return new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10));
  }

  const dt = new Date(s);
  return isNaN(dt.getTime()) ? null : dt;
};

// Helper: Cek kecocokan hari persis (dengan standardizeDate cache)
const isSameDay = (itemDateStr, targetYMD) => {
  if (!itemDateStr) return false;
  return standardizeDate(itemDateStr) === targetYMD;
};

// Cache pencocokan petugas untuk mengeliminasi alokasi string dan regex berulang
const memberMatchCache = new Map();

// Helper: Cek kecocokan nama / username petugas (Fast path + Cache)
const isMatchMemberFast = (rawOfficer, member) => {
  if (!rawOfficer || !member) return false;
  const raw = String(rawOfficer).trim().toLowerCase().replace(/^@/, '');
  if (!raw || raw === '-' || raw === 'unknown') return false;

  const mKey = member.id || member._uName || member._mName || member.nama;
  const cacheKey = raw + '||' + mKey;
  const cached = memberMatchCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const uName = member._uName !== undefined ? member._uName : String(member.username || '').trim().toLowerCase().replace(/^@/, '');
  const mName = member._mName !== undefined ? member._mName : String(member.nama || '').trim().toLowerCase();
  const mEmail = member._email !== undefined ? member._email : String(member.email || '').trim().toLowerCase();
  const mNik = member._nik !== undefined ? member._nik : String(member.nik || '').trim().toLowerCase();

  let res = false;
  if (mNik && raw === mNik) {
    res = true;
  } else if (mEmail && raw === mEmail) {
    res = true;
  } else if (uName && raw === uName) {
    res = true;
  } else if (mName && raw === mName) {
    res = true;
  } else if (uName && (raw.startsWith(uName) || uName.startsWith(raw))) {
    res = true;
  } else {
    const rawTokens = raw.split(/[._\s-]+/).filter(t => t.length >= 3);
    const primaryMemberName = member._primaryName !== undefined 
      ? member._primaryName 
      : (mName.split(/[._\s-]+/).filter(t => t.length >= 3)[0] || '');

    if (primaryMemberName && primaryMemberName.length >= 3 && (rawTokens.includes(primaryMemberName) || raw.startsWith(primaryMemberName))) {
      res = true;
    } else if (uName && rawTokens.includes(uName)) {
      res = true;
    }
  }

  if (memberMatchCache.size > 10000) memberMatchCache.clear();
  memberMatchCache.set(cacheKey, res);
  return res;
};

const isMatchMember = isMatchMemberFast;

export default function TeamPerformanceView({
  teknisiList = [],
  pelangganData = [],
  visitData = [],
  odpData = [],
  woDispatchData = [],
  onLocalWoDispatchDelete,
  isLoading = false,
  isSyncing = false,
  onRefresh,
  onRefreshSilent,
  currentUser = null,
  userRole = '',
  pendingPetugasCount: externalPendingPetugasCount = null,
  onPendingPetugasCountChange = null
}) {
  // Deteksi role admin (dari prop userRole, currentUser, atau fallback ke otas_user di localStorage)
  const isAdmin = useMemo(() => {
    if (userRole === 'admin') return true;
    if (currentUser?.role === 'admin') return true;
    try {
      const stored = localStorage.getItem('otas_user');
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed?.role === 'admin';
      }
    } catch {}
    return false;
  }, [userRole, currentUser]);

  // Tanggal Harian yang dipilih
  const todayYMD = useMemo(() => formatDateToYMD(new Date()), []);
  const [selectedDateYMD, setSelectedDateYMD] = useState(todayYMD);

  // Filter Stasiun & Pencarian
  const [stationFilter, setStationFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Modals & Snapshot State
  const snapshotRef = useRef(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isPantauTimOpen, setIsPantauTimOpen] = useState(false);
  const [isManagePetugasOpen, setIsManagePetugasOpen] = useState(false);
  const [localPendingPetugasCount, setLocalPendingPetugasCount] = useState(0);
  const pendingPetugasCount = typeof externalPendingPetugasCount === 'number'
    ? externalPendingPetugasCount
    : localPendingPetugasCount;

  const updatePendingCount = useCallback((nextCount) => {
    setLocalPendingPetugasCount(nextCount);
    if (typeof onPendingPetugasCountChange === 'function') {
      onPendingPetugasCountChange(nextCount);
    }
  }, [onPendingPetugasCountChange]);

  const fetchPendingPetugasCount = useCallback(async () => {
    if (!isAdmin) {
      updatePendingCount(0);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('list_petugas')
        .select('id', { count: 'exact', head: true })
        .ilike('status', 'pending');
      if (!error && typeof count === 'number') {
        updatePendingCount(count);
      }
    } catch (_e) { }
  }, [isAdmin, updatePendingCount]);

  useEffect(() => {
    if (isAdmin) {
      fetchPendingPetugasCount();
    }
  }, [isAdmin, fetchPendingPetugasCount]);
  const [detailModal, setDetailModal] = useState({ isOpen: false, teamData: null, activeTab: 'semua' });
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  // Modal Konfirmasi Kustom (Pengganti window.confirm / alert bawaan browser)
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Ya, Hapus',
    cancelText: 'Batal',
    confirmType: 'danger',
    onConfirm: null
  });

  // Modal Kelola Tim & Team Leader
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [draftClusters, setDraftClusters] = useState([]);
  const [activeStationIdx, setActiveStationIdx] = useState(0);
  const [stationTagInput, setStationTagInput] = useState('');

  const [isSavingClusters, setIsSavingClusters] = useState(false);
  const [isClustersLoading, setIsClustersLoading] = useState(() => {
    try {
      const saved = localStorage.getItem('starlite_station_clusters_v3');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return false;
      }
    } catch (e) {}
    return true;
  });

  // Plotting Tim per Stasiun (Disimpan di Supabase Cloud dengan fallback localStorage)
  const [stationClusters, setStationClusters] = useState(() => {
    try {
      const saved = localStorage.getItem('starlite_station_clusters_v3');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn("Gagal membaca saved clusters:", e);
    }
    return [];
  });

  // Sinkronisasi data plotting tim dari Supabase Cloud & Realtime Listener
  useEffect(() => {
    let isMounted = true;

    const fetchSupabaseClusters = async () => {
      setIsClustersLoading(true);
      try {
        const { data, error } = await supabase
          .from('starlite_team_config')
          .select('clusters')
          .eq('id', 'current_clusters')
          .maybeSingle();

        if (!error && data && Array.isArray(data.clusters) && data.clusters.length > 0) {
          if (isMounted) {
            setStationClusters(data.clusters);
            try {
              localStorage.setItem('starlite_station_clusters_v3', JSON.stringify(data.clusters));
            } catch (e) {
              console.error(e);
            }
          }
        } else if (!error && (!data || !data.clusters || data.clusters.length === 0)) {
          // Jika di cloud belum ada data tetapi ada data lokal, unggah data lokal ke cloud
          const localData = localStorage.getItem('starlite_station_clusters_v3');
          if (localData) {
            try {
              const parsed = JSON.parse(localData);
              if (Array.isArray(parsed) && parsed.length > 0) {
                await supabase.from('starlite_team_config').upsert({
                  id: 'current_clusters',
                  clusters: parsed,
                  updated_at: new Date().toISOString()
                });
              }
            } catch (e) { }
          }
        }
      } catch (err) {
        console.warn("Info sinkronisasi tim Supabase:", err);
      } finally {
        if (isMounted) setIsClustersLoading(false);
      }
    };

    fetchSupabaseClusters();

    // Listener Realtime Supabase (Otomatis sinkron jika ada admin lain mengubah tim)
    const channel = supabase
      .channel('public:starlite_team_config')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'starlite_team_config', filter: 'id=eq.current_clusters' },
        (payload) => {
          if (payload.new && Array.isArray(payload.new.clusters) && payload.new.clusters.length > 0) {
            if (isMounted) {
              setStationClusters(payload.new.clusters);
              try {
                localStorage.setItem('starlite_station_clusters_v3', JSON.stringify(payload.new.clusters));
              } catch (e) { }
            }
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  // Lookup data teknisi dari database untuk saran autocomplete & resolusi username
  const teknisiLookupMap = useMemo(() => {
    const map = new Map();
    (teknisiList || []).forEach(t => {
      if (t.nama) {
        const trimmed = t.nama.trim().toLowerCase();
        let u = (t.username || t.telegram || '').trim();
        if (u && u !== '-' && !u.startsWith('@')) {
          u = '@' + u;
        }
        map.set(trimmed, {
          nama: t.nama.trim(),
          username: u
        });
      }
    });
    return map;
  }, [teknisiList]);

  // Cache resolusi username teknisi per instance
  const memberUsernameCache = useRef(new Map());

  // Helper: Dapatkan username teknisi untuk ditampilkan di bawah nama tim (dengan Cache)
  const getMemberUsername = useCallback((a) => {
    if (!a) return '';
    const key = (a.nama || '') + '||' + (a.username || '');
    const cached = memberUsernameCache.current.get(key);
    if (cached !== undefined) return cached;

    // 1. Cek langsung username di anggota tim
    let u = (a.username || '').trim();

    // 2. Jika belum ada di a.username, cari di data teknisi (teknisiList) berdasarkan nama lengkap
    if (!u && a.nama) {
      const trimmedNama = a.nama.trim().toLowerCase();
      const found = teknisiLookupMap.get(trimmedNama);
      if (found && found.username) {
        u = found.username.trim();
      } else {
        // Coba cari kecocokan sebagian jika nama lengkap lebih panjang atau berupa substring
        for (const [k, v] of teknisiLookupMap.entries()) {
          if (v.username && (trimmedNama.includes(k) || k.includes(trimmedNama))) {
            u = v.username.trim();
            break;
          }
        }
      }
    }

    let res = '';
    if (u && u !== '-') {
      res = u.startsWith('@') ? u : `@${u}`;
    } else if (a.nama) {
      // 3. Fallback jika teknisi belum memiliki username: tampilkan nama panggilan (kata pertama)
      res = a.nama.trim().split(/\s+/)[0];
    }
    memberUsernameCache.current.set(key, res);
    return res;
  }, [teknisiLookupMap]);

  const uniqueTeknisiList = useMemo(() => {
    return Array.from(teknisiLookupMap.values());
  }, [teknisiLookupMap]);

  // Master Default Kode Stasiun dari Database (Tabel starlite_station_counts kolom kode_stasiun)
  const DEFAULT_STATION_CODES = [
    { kode_stasiun: 'ATA', stasiun: 'Alastua', sektor: 'Tengah' },
    { kode_stasiun: 'BBG', stasiun: 'Brumbung', sektor: 'Tengah' },
    { kode_stasiun: 'KBD', stasiun: 'Kalibodri', sektor: 'Barat' },
    { kode_stasiun: 'KLN', stasiun: 'Kaliwungu', sektor: 'Barat' },
    { kode_stasiun: 'KNN', stasiun: 'Kradenan', sektor: 'Timur' },
    { kode_stasiun: 'KNS', stasiun: 'Krengseng', sektor: 'Barat' },
    { kode_stasiun: 'RBG', stasiun: 'Randublatung', sektor: 'Timur' },
    { kode_stasiun: 'SMT', stasiun: 'Semarang Tawang', sektor: 'Tengah' },
    { kode_stasiun: 'SL', stasiun: 'Sulur', sektor: 'Timur' },
    { kode_stasiun: 'WDU', stasiun: 'Wadu', sektor: 'Timur' },
    { kode_stasiun: 'WLR', stasiun: 'Weleri', sektor: 'Barat' }
  ];

  const [stationMasterList, setStationMasterList] = useState(DEFAULT_STATION_CODES);

  // Fetch data kode_stasiun langsung dari tabel starlite_station_counts Supabase
  useEffect(() => {
    let isMounted = true;
    const fetchStationMaster = async () => {
      try {
        const { data, error } = await supabase
          .from('starlite_station_counts')
          .select('stasiun, kode_stasiun, sektor');
        if (!error && Array.isArray(data) && data.length > 0 && isMounted) {
          const validList = data
            .filter(d => d.kode_stasiun)
            .map(d => ({
              kode_stasiun: String(d.kode_stasiun).trim().toUpperCase(),
              stasiun: String(d.stasiun || '').trim(),
              sektor: d.sektor || ''
            }));
          if (validList.length > 0) {
            setStationMasterList(validList);
          }
        }
      } catch (e) {
        console.warn("Gagal fetch master stasiun dari starlite_station_counts:", e);
      }
    };
    fetchStationMaster();
    return () => { isMounted = false; };
  }, []);

  // Mapping Kode Stasiun ke Nama Stasiun
  const stationCodeToNameMap = useMemo(() => {
    const map = {};
    stationMasterList.forEach(s => {
      if (s.kode_stasiun) {
        map[s.kode_stasiun.toUpperCase()] = s.stasiun;
      }
    });
    return map;
  }, [stationMasterList]);

  // Mapping Nama Panjang Stasiun ke Kode Stasiun
  const stationNameToCodeMap = useMemo(() => {
    const map = {};
    stationMasterList.forEach(s => {
      if (s.kode_stasiun) {
        const code = s.kode_stasiun.toUpperCase();
        if (s.stasiun) {
          map[s.stasiun.toUpperCase()] = code;
        }
        map[code] = code;
      }
    });
    // Alias fleksibel
    map['TAWANG'] = 'SMT';
    map['SEMARANG TAWANG'] = 'SMT';
    return map;
  }, [stationMasterList]);

  // Helper: Ambil array daftar stasiun dari suatu cluster (support st.stasiunList array & st.stasiun string)
  const getStationList = (st) => {
    if (!st) return [];
    if (Array.isArray(st.stasiunList) && st.stasiunList.length > 0) {
      return st.stasiunList;
    }
    if (st.stasiun) {
      return String(st.stasiun).split(/[-–—,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    }
    return [];
  };

  // Mapping Kode Stasiun & Nama Stasiun ke Wilayah Sektor
  const stationCodeToSektorMap = useMemo(() => {
    const map = {};
    DEFAULT_STATION_CODES.forEach(s => {
      if (s.sektor) {
        if (s.kode_stasiun) map[s.kode_stasiun.toUpperCase()] = s.sektor;
        if (s.stasiun) map[s.stasiun.toUpperCase()] = s.sektor;
      }
    });
    stationMasterList.forEach(s => {
      if (s.sektor) {
        if (s.kode_stasiun) map[s.kode_stasiun.toUpperCase()] = s.sektor;
        if (s.stasiun) map[s.stasiun.toUpperCase()] = s.sektor;
      }
    });
    return map;
  }, [stationMasterList]);

  // Helper: Ambil nama sektor dari cluster / stasiun (e.g. 'Barat', 'Tengah', 'Timur')
  const getClusterSektor = (sc) => {
    if (!sc) return '';
    if (sc.sektor && typeof sc.sektor === 'string' && sc.sektor.trim()) {
      return sc.sektor.trim();
    }
    const list = getStationList(sc);
    const sektors = Array.from(new Set(
      list.map(st => {
        const u = String(st || '').trim().toUpperCase();
        return stationCodeToSektorMap[u] || (stationNameToCodeMap[u] && stationCodeToSektorMap[stationNameToCodeMap[u]]);
      }).filter(Boolean)
    ));
    if (sektors.length > 0) {
      return sektors.join(' / ');
    }
    if (sc.stasiun) {
      const u = String(sc.stasiun).trim().toUpperCase();
      if (stationCodeToSektorMap[u]) return stationCodeToSektorMap[u];
    }
    return '';
  };

  // Helper: Kelas styling badge sektor (Barat: Emerald, Tengah: Blue, Timur: Orange)
  const getSektorBadgeClass = (sektor) => {
    switch (sektor) {
      case 'Barat':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Tengah':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Timur':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  // Helper: Kelas styling kolom vertikal Sektor (Desain Vertikal Merged)
  const getSektorVerticalClass = (sektor) => {
    switch (sektor) {
      case 'Barat':
        return 'bg-emerald-50/75 text-emerald-950 border-r border-emerald-200/80';
      case 'Tengah':
        return 'bg-blue-50/75 text-blue-950 border-r border-blue-200/80';
      case 'Timur':
        return 'bg-amber-50/75 text-amber-950 border-r border-amber-200/80';
      default:
        return 'bg-slate-50 text-slate-800 border-r border-slate-200';
    }
  };

  // Helper: Theme warna kartu per Sektor (Netral bersih tanpa garis/corak dekoratif)
  const getSektorCardTheme = (sektor) => {
    switch (sektor) {
      case 'Barat':
        return {
          headerBg: 'bg-slate-50 border-b border-slate-200/80',
          title: 'text-slate-900',
          pill: 'bg-white text-slate-600 border-slate-200/90',
          totalRow: 'bg-emerald-50/60 text-emerald-950 border-t-2 border-emerald-200/80'
        };
      case 'Tengah':
        return {
          headerBg: 'bg-slate-50 border-b border-slate-200/80',
          title: 'text-slate-900',
          pill: 'bg-white text-slate-600 border-slate-200/90',
          totalRow: 'bg-blue-50/60 text-blue-950 border-t-2 border-blue-200/80'
        };
      case 'Timur':
        return {
          headerBg: 'bg-slate-50 border-b border-slate-200/80',
          title: 'text-slate-900',
          pill: 'bg-white text-slate-600 border-slate-200/90',
          totalRow: 'bg-amber-50/60 text-amber-950 border-t-2 border-amber-200/80'
        };
      default:
        return {
          headerBg: 'bg-slate-50 border-b border-slate-200/80',
          title: 'text-slate-900',
          pill: 'bg-white text-slate-600 border-slate-200/90',
          totalRow: 'bg-slate-100/80 text-slate-900 border-t-2 border-slate-200'
        };
    }
  };

  // Helper: Warna badge PROD berjenjang (Hijau >=80%, Amber 50-79%, Rose <50%)
  const getProdBadgeClass = (prodVal, hasWO = true) => {
    if (!hasWO) return 'bg-slate-50 text-slate-600 border-slate-200/80';
    if (prodVal >= 80) return 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
    if (prodVal >= 50) return 'bg-amber-50 text-amber-700 border-amber-200/80';
    return 'bg-rose-50 text-rose-700 border-rose-200/80';
  };

  // Helper: Tentukan track tim ('PROVISIONING' atau 'ASSURANCE'; legacy 'SAT' masuk ke ASSURANCE)
  const getTeamTrack = (tm) => {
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
  };

  // Helper: Ambil nama Team Leader efektif untuk tim (prioritas TL tim -> TL Provisioning / TL Assurance -> legacy teamLeader)
  const getTeamTL = (sc, tm) => {
    const explicit = String(tm?.teamLeader || '').trim();
    if (explicit) return explicit;
    if (getTeamTrack(tm) === 'ASSURANCE') {
      return String(sc?.tlAssurance || sc?.teamLeader || '').trim();
    }
    return String(sc?.tlProvisioning || sc?.teamLeader || '').trim();
  };

  // Helper: Ambil cakupan stasiun untuk satu tim (mendukung override stasiun per tim dalam cluster sektor)
  const getTeamStationDisplay = (sc, tm) => {
    const explicit = String(tm?.stasiun || '').trim();
    return explicit || String(sc?.stasiun || '-').trim();
  };

  const getTeamStationList = (sc, tm) => {
    if (Array.isArray(tm?.stasiunList) && tm.stasiunList.length > 0) {
      return tm.stasiunList;
    }
    const explicit = String(tm?.stasiun || '').trim();
    if (explicit) {
      const parsed = explicit.split(/[-–—,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
      if (parsed.length > 0) return parsed;
    }
    return getStationList(sc);
  };

  // Handler Buka Modal Kelola Tim
  const handleOpenManageModal = () => {
    const list = JSON.parse(JSON.stringify(stationClusters || []));
    const sektorSpvMap = new Map();
    list.forEach(st => {
      const sek = getClusterSektor(st).toLowerCase();
      const spv = String(st.spvSite || '').trim();
      if (sek && spv && !sektorSpvMap.has(sek)) {
        sektorSpvMap.set(sek, spv);
      }
    });
    list.forEach(st => {
      if (!st.stasiunList || !Array.isArray(st.stasiunList) || st.stasiunList.length === 0) {
        st.stasiunList = st.stasiun
          ? String(st.stasiun).split(/[-–—,]+/).map(s => s.trim().toUpperCase()).filter(Boolean)
          : [];
      }
      const sek = getClusterSektor(st).toLowerCase();
      if (!String(st.spvSite || '').trim() && sek && sektorSpvMap.has(sek)) {
        st.spvSite = sektorSpvMap.get(sek);
      }
      if (st.tlProvisioning === undefined && st.teamLeader) {
        const hasProv = (st.teams || []).some(t => getTeamTrack(t) === 'PROVISIONING');
        if (hasProv) st.tlProvisioning = st.teamLeader;
      }
      if (st.tlAssurance === undefined && st.teamLeader) {
        const hasAssur = (st.teams || []).some(t => getTeamTrack(t) === 'ASSURANCE');
        if (hasAssur) st.tlAssurance = st.teamLeader;
      }
    });

    if (list.length === 0) {
      list.push({
        stasiun: '',
        stasiunList: [],
        spvSite: '',
        teamLeader: '',
        tlProvisioning: '',
        tlAssurance: '',
        teams: [
          {
            id: `tm_${Date.now()}_1`,
            nama: '',
            stasiun: '',
            jenisTim: 'Provisioning',
            anggota: [
              { nama: '', username: '' },
              { nama: '', username: '' }
            ]
          }
        ]
      });
    }
    setDraftClusters(list);
    setActiveStationIdx(0);
    setStationTagInput('');
    setIsManageModalOpen(true);
  };

  // Handler Tambah Tag Kode Stasiun Baru ke Cluster Aktif
  const handleAddStationTag = (rawName) => {
    let name = String(rawName || '').trim().toUpperCase();
    if (!name) return;

    // Jika input dalam format "WDU - WADU" atau "WDU (WADU)", ambil kode stasiunnya
    if (name.includes(' - ')) {
      name = name.split(' - ')[0].trim().toUpperCase();
    } else if (name.includes('(')) {
      name = name.split('(')[0].trim().toUpperCase();
    }

    // Jika user mengetik nama lengkap stasiun (misal "WADU"), konversi otomatis ke kode_stasiun ("WDU")
    if (stationNameToCodeMap[name]) {
      name = stationNameToCodeMap[name];
    }

    setDraftClusters(prev => {
      const next = [...prev];
      const cur = { ...next[activeStationIdx] };
      const currentList = Array.isArray(cur.stasiunList) && cur.stasiunList.length > 0
        ? [...cur.stasiunList]
        : (cur.stasiun ? String(cur.stasiun).split(/[-–—,]+/).map(s => s.trim().toUpperCase()).filter(Boolean) : []);

      if (!currentList.includes(name)) {
        currentList.push(name);
      }

      const combinedName = currentList.join(' - ');
      cur.stasiunList = currentList;
      cur.stasiun = combinedName;
      cur.teams = (cur.teams || []).map(t => ({ ...t, stasiun: combinedName }));

      next[activeStationIdx] = cur;
      return next;
    });

    setStationTagInput('');
  };

  // Handler Hapus Tag Stasiun dari Cluster Aktif
  const handleRemoveStationTag = (tagIdx) => {
    setDraftClusters(prev => {
      const next = [...prev];
      const cur = { ...next[activeStationIdx] };
      let currentList = Array.isArray(cur.stasiunList) && cur.stasiunList.length > 0
        ? [...cur.stasiunList]
        : (cur.stasiun ? String(cur.stasiun).split(/[-–—,]+/).map(s => s.trim().toUpperCase()).filter(Boolean) : []);

      currentList = currentList.filter((_, i) => i !== tagIdx);
      const combinedName = currentList.join(' - ');
      cur.stasiunList = currentList;
      cur.stasiun = combinedName;
      cur.teams = (cur.teams || []).map(t => ({ ...t, stasiun: combinedName }));

      next[activeStationIdx] = cur;
      return next;
    });
  };

  // Handler Simpan Konfigurasi Tim ke Supabase Cloud & LocalStorage
  const handleSaveClusters = async () => {
    for (let i = 0; i < draftClusters.length; i++) {
      const st = draftClusters[i];
      const sList = getStationList(st);
      if (sList.length === 0 && (!st.stasiun || !st.stasiun.trim())) {
        showToast(`Stasiun #${i + 1} belum memiliki stasiun yang dipilih!`, 'error');
        setActiveStationIdx(i);
        return;
      }
      if (!st.teams || st.teams.length === 0) {
        showToast(`Stasiun "${st.stasiun || '#' + (i + 1)}" minimal harus memiliki 1 tim!`, 'error');
        setActiveStationIdx(i);
        return;
      }
    }

    setIsSavingClusters(true);
    const clustersToSave = draftClusters.map(st => ({
      ...st,
      sektor: getClusterSektor(st) || st.sektor || ''
    }));
    setStationClusters(clustersToSave);

    // 1. Simpan ke LocalStorage sebagai cache cepat
    try {
      localStorage.setItem('starlite_station_clusters_v3', JSON.stringify(clustersToSave));
    } catch (e) {
      console.error(e);
    }

    // 2. Simpan ke Supabase Cloud (starlite_team_config)
    let isCloudSuccess = false;
    try {
      const { error: sbErr } = await supabase
        .from('starlite_team_config')
        .upsert({
          id: 'current_clusters',
          clusters: clustersToSave,
          updated_at: new Date().toISOString()
        });

      if (!sbErr) {
        isCloudSuccess = true;
      } else {
        console.warn("Supabase upsert warning:", sbErr.message);
      }
    } catch (err) {
      console.warn("Supabase save error:", err);
    } finally {
      setIsSavingClusters(false);
    }

    if (isCloudSuccess) {
      showToast('Konfigurasi Tim & Stasiun berhasil disimpan!', 'success');

      logActivity({
        module: 'Monitoring Tim',
        action: 'UPDATE_KONFIGURASI_TIM',
        description: `Memperbarui konfigurasi cluster & stasiun tim operasional (${clustersToSave.length} cluster)`,
        metadata: { clusterCount: clustersToSave.length }
      });
    } else {
      showToast('Konfigurasi Tim & Stasiun tersimpan di penyimpanan lokal.', 'info');
    }
    setIsManageModalOpen(false);
  };

  // Handler Tambah Stasiun Baru
  const handleAddStation = () => {
    const newSt = {
      stasiun: '',
      stasiunList: [],
      spvSite: '',
      teamLeader: '',
      tlProvisioning: '',
      tlAssurance: '',
      teams: [
        {
          id: `tm_${Date.now()}_1`,
          nama: 'TIM 1',
          stasiun: '',
          jenisTim: 'Provisioning',
          anggota: [
            { nama: '', username: '' },
            { nama: '', username: '' }
          ]
        }
      ]
    };
    setDraftClusters(prev => [...prev, newSt]);
    setActiveStationIdx(draftClusters.length);
    setStationTagInput('');
  };

  // Handler Geser Urutan Stasiun (Atas / Bawah) di Kelola Tim
  const handleMoveStation = (idx, dir, e) => {
    if (e) e.stopPropagation();
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= draftClusters.length) return;
    setDraftClusters(prev => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
    if (activeStationIdx === idx) {
      setActiveStationIdx(targetIdx);
    } else if (activeStationIdx === targetIdx) {
      setActiveStationIdx(idx);
    }
  };

  // Handler Hapus Stasiun (Menggunakan Modal Konfirmasi Kustom)
  const handleDeleteStation = (idx) => {
    if (draftClusters.length <= 1) {
      showToast('Minimal harus ada 1 stasiun!', 'error');
      return;
    }
    const targetName = draftClusters[idx]?.stasiun || 'ini';
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Stasiun',
      message: `Yakin ingin menghapus stasiun "${targetName}" beserta seluruh timnya?`,
      confirmText: 'Ya, Hapus Stasiun',
      cancelText: 'Batal',
      confirmType: 'danger',
      onConfirm: () => {
        setDraftClusters(prev => prev.filter((_, i) => i !== idx));
        setActiveStationIdx(prev => (prev >= idx ? Math.max(0, prev - 1) : prev));
        showToast(`Stasiun "${targetName}" berhasil dihapus.`, 'info');
      }
    });
  };

  // Handler Update Field Stasiun (Nama / SPV Site / TL / Sektor)
  const handleUpdateStationField = (field, val) => {
    setDraftClusters(prev => {
      const next = [...prev];
      const cur = { ...next[activeStationIdx], [field]: val };
      if (field === 'stasiun') {
        cur.teams = (cur.teams || []).map(t => ({ ...t, stasiun: val }));
      }
      if (field === 'tlProvisioning' || field === 'tlAssurance') {
        cur.teamLeader = String(
          (field === 'tlProvisioning' ? val : cur.tlProvisioning) ||
          (field === 'tlAssurance' ? val : cur.tlAssurance) ||
          cur.teamLeader ||
          ''
        ).trim();
      }
      if (field === 'sektor') {
        const newSek = getClusterSektor(cur).toLowerCase();
        if (newSek) {
          const existingSpv = prev.find((sc, idx) => idx !== activeStationIdx && getClusterSektor(sc).toLowerCase() === newSek && String(sc.spvSite || '').trim())?.spvSite;
          if (existingSpv !== undefined) {
            cur.spvSite = existingSpv;
          }
        }
      }
      next[activeStationIdx] = cur;
      if (field === 'spvSite') {
        const targetSektor = getClusterSektor(cur).toLowerCase();
        if (targetSektor) {
          return next.map((sc, idx) => {
            if (idx !== activeStationIdx && getClusterSektor(sc).toLowerCase() === targetSektor) {
              return { ...sc, spvSite: val };
            }
            return sc;
          });
        }
      }
      return next;
    });
  };

  // Handler Terapkan TL Provisioning / TL Assurance ke seluruh stasiun pada Sektor yang sama
  const handleApplySektorTL = (field, val) => {
    const curSt = draftClusters[activeStationIdx];
    const targetSektor = getClusterSektor(curSt);
    const tlValue = String(val || '').trim();
    if (!targetSektor) {
      showToast('Pilih Wilayah Sektor terlebih dahulu!', 'error');
      return;
    }
    if (!tlValue) {
      showToast('Isi nama Team Leader terlebih dahulu!', 'error');
      return;
    }
    let updatedClusters = 0;
    setDraftClusters(prev => prev.map(sc => {
      if (getClusterSektor(sc).toLowerCase() === targetSektor.toLowerCase()) {
        updatedClusters++;
        const nextSc = { ...sc, [field]: tlValue };
        if (!nextSc.teamLeader) {
          nextSc.teamLeader = tlValue;
        }
        return nextSc;
      }
      return sc;
    }));
    const label = field === 'tlAssurance' ? 'TL Assurance' : 'TL Provisioning';
    showToast(`${label} "${tlValue}" diterapkan ke ${updatedClusters} wilayah di Sektor ${targetSektor}!`, 'success');
  };

  // Handler Tambah Tim di Stasiun Aktif
  const handleAddTeam = () => {
    setDraftClusters(prev => {
      const next = [...prev];
      const cur = { ...next[activeStationIdx] };
      const teams = [...(cur.teams || [])];
      const newNum = teams.length + 1;
      teams.push({
        id: `tm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        nama: `TIM ${newNum}`,
        stasiun: cur.stasiun,
        jenisTim: 'Provisioning',
        anggota: [
          { nama: '', username: '' },
          { nama: '', username: '' }
        ]
      });
      cur.teams = teams;
      next[activeStationIdx] = cur;
      return next;
    });
  };

  // Handler Hapus Tim (Menggunakan Modal Konfirmasi Kustom)
  const handleDeleteTeam = (teamIdx) => {
    const cur = draftClusters[activeStationIdx];
    if ((cur?.teams || []).length <= 1) {
      showToast('Setiap stasiun minimal harus memiliki 1 tim!', 'error');
      return;
    }
    const teamName = cur?.teams?.[teamIdx]?.nama || `Tim #${teamIdx + 1}`;
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Tim Teknisi',
      message: `Yakin ingin menghapus "${teamName}" dari stasiun ${cur.stasiun || 'ini'}?`,
      confirmText: 'Ya, Hapus Tim',
      cancelText: 'Batal',
      confirmType: 'danger',
      onConfirm: () => {
        setDraftClusters(prev => {
          const next = [...prev];
          const curSt = { ...next[activeStationIdx] };
          curSt.teams = curSt.teams.filter((_, i) => i !== teamIdx);
          next[activeStationIdx] = curSt;
          return next;
        });
        showToast(`"${teamName}" berhasil dihapus.`, 'info');
      }
    });
  };

  // Handler Update Nama Tim
  const handleUpdateTeamName = (teamIdx, val) => {
    setDraftClusters(prev => {
      const next = [...prev];
      const curSt = { ...next[activeStationIdx] };
      const teams = [...curSt.teams];
      teams[teamIdx] = { ...teams[teamIdx], nama: val };
      curSt.teams = teams;
      next[activeStationIdx] = curSt;
      return next;
    });
  };

  // Handler Update Jenis Tim (e.g. Provisioning, SAT, atau custom)
  const handleUpdateTeamType = (teamIdx, val) => {
    setDraftClusters(prev => {
      const next = [...prev];
      const curSt = { ...next[activeStationIdx] };
      const teams = [...curSt.teams];
      teams[teamIdx] = { ...teams[teamIdx], jenisTim: val };
      curSt.teams = teams;
      next[activeStationIdx] = curSt;
      return next;
    });
  };

  // Handler Auto-Generate Nama Tim (e.g. "ADJI - ANDIKA")
  const handleAutoTeamName = (teamIdx) => {
    const curSt = draftClusters[activeStationIdx];
    const team = curSt?.teams?.[teamIdx];
    const m1 = (team?.anggota?.[0]?.nama || '').trim();
    const m2 = (team?.anggota?.[1]?.nama || '').trim();
    if (!m1 && !m2) {
      showToast('Isi nama teknisi terlebih dahulu!', 'info');
      return;
    }
    const name1 = (m1.split(/\s+/)[0] || 'TEKNISI 1').toUpperCase();
    const name2 = (m2.split(/\s+/)[0] || 'TEKNISI 2').toUpperCase();
    handleUpdateTeamName(teamIdx, `${name1} - ${name2}`);
  };

  // Handler Update Anggota Teknisi (Nama & Username Telegram)
  const handleUpdateMember = (teamIdx, memberIdx, field, val) => {
    setDraftClusters(prev => {
      const next = [...prev];
      const curSt = { ...next[activeStationIdx] };
      const teams = [...curSt.teams];
      const team = { ...teams[teamIdx] };
      const anggota = [...(team.anggota || [{}, {}])];

      let updatedMember = { ...anggota[memberIdx], [field]: val };
      if (field === 'nama') {
        const found = teknisiLookupMap.get(val.trim().toLowerCase());
        if (found && found.username && !updatedMember.username) {
          updatedMember.username = found.username.startsWith('@') ? found.username : `@${found.username}`;
        }
      }

      anggota[memberIdx] = updatedMember;
      team.anggota = anggota;
      teams[teamIdx] = team;
      curSt.teams = teams;
      next[activeStationIdx] = curSt;
      return next;
    });
  };

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3000);
  };

  // Navigasi Tanggal Harian
  const shiftDate = (days) => {
    const cur = new Date(selectedDateYMD + 'T00:00:00');
    cur.setDate(cur.getDate() + days);
    setSelectedDateYMD(formatDateToYMD(cur));
  };

  const formattedSelectedDate = useMemo(() => {
    try {
      const d = new Date(selectedDateYMD + 'T00:00:00');
      return d.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });
    } catch (e) {
      return selectedDateYMD;
    }
  }, [selectedDateYMD]);

  // Lookup master teknisiList untuk memperkaya email & nik anggota tim
  const teknisiIdentityLookup = useMemo(() => {
    const byName = new Map();
    const byUsername = new Map();
    (teknisiList || []).forEach(t => {
      const tName = String(t.nama || t.nama_lengkap || '').trim().toLowerCase();
      const tUser = String(t.username || t.username_telegram || '').trim().toLowerCase().replace(/^@/, '');
      if (tName) byName.set(tName, t);
      if (tUser) byUsername.set(tUser, t);
    });
    return { byName, byUsername };
  }, [teknisiList]);

  // Flatten all teams untuk kalkulasi metrik & pre-indexing member/search
  const allTeamsFlat = useMemo(() => {
    const list = [];
    stationClusters.forEach(sc => {
      const clusterSektor = getClusterSektor(sc) || 'Lainnya';
      (sc.teams || []).forEach(tm => {
        const track = getTeamTrack(tm);
        const resolvedTL = getTeamTL(sc, tm);
        const resolvedStasiun = getTeamStationDisplay(sc, tm);
        const sCodes = getTeamStationList(sc, tm);
        const normalizedMembers = (tm.anggota || []).map(m => {
          const uName = String(m.username || '').trim().toLowerCase().replace(/^@/, '');
          const mName = String(m.nama || '').trim().toLowerCase();
          const matchedMaster = (uName && teknisiIdentityLookup.byUsername.get(uName)) || (mName && teknisiIdentityLookup.byName.get(mName)) || null;
          const mEmail = String(m.email || matchedMaster?.email || '').trim().toLowerCase();
          const mNik = String(m.nik || matchedMaster?.nik || '').trim().toLowerCase();
          const tokens = mName.split(/[._\s-]+/).filter(t => t.length >= 3);
          const primaryName = tokens[0] && tokens[0].length >= 3 ? tokens[0] : '';
          return {
            ...m,
            email: m.email || matchedMaster?.email || '',
            nik: m.nik || matchedMaster?.nik || '',
            _uName: uName,
            _mName: mName,
            _email: mEmail,
            _nik: mNik,
            _tokens: tokens,
            _primaryName: primaryName
          };
        });

        const searchParts = [
          tm.nama || '',
          resolvedStasiun,
          sc.stasiun || '',
          sc.spvSite || '',
          resolvedTL,
          sc.tlProvisioning || '',
          sc.tlAssurance || '',
          sc.teamLeader || '',
          clusterSektor,
          track === 'ASSURANCE' ? 'assurance sat' : 'provisioning',
          ...normalizedMembers.map(m => (m.nama || '') + ' ' + (m.username || '')),
          ...sCodes
        ];

        list.push({
          ...tm,
          anggota: normalizedMembers,
          stasiun: resolvedStasiun,
          clusterStasiun: sc.stasiun,
          spvSite: String(sc.spvSite || '').trim(),
          teamLeader: resolvedTL,
          track,
          sektor: clusterSektor,
          stasiunList: sCodes,
          _searchStr: searchParts.join(' ').toLowerCase()
        });
      });
    });
    return list;
  }, [stationClusters, teknisiIdentityLookup, stationCodeToSektorMap, stationNameToCodeMap]);

  // =========================================================================
  // KALKULASI METRIK HARIAN YANG AKURAT (MURNI PADA HARI selectedDateYMD)
  // Format Konsep: WO, Aktivasi, Visit, Dismantle, Pending, Outstanding
  // =========================================================================
  const teamMetricsMap = useMemo(() => {
    const map = {};

    const cleanVal = (v, fallback = '-') => {
      if (v === undefined || v === null) return fallback;
      const s = String(v).trim();
      return (s === '' || s === 'null' || s === 'undefined') ? fallback : s;
    };

    // Helper resolusi kode stasiun dari item (nama stasiun / kode ODP)
    const resolveItemStationCode = (item) => {
      if (!item) return '';
      const rawSt = String(item.stasiun || '').trim().toUpperCase();
      if (rawSt) {
        if (stationNameToCodeMap[rawSt]) return stationNameToCodeMap[rawSt];
        for (const [name, code] of Object.entries(stationNameToCodeMap)) {
          if (rawSt.includes(name)) return code;
        }
      }
      const rawOdp = String(item.odpAktual || item.odp || item.kodeOdp || item.kode_odp || '').trim().toUpperCase();
      if (rawOdp) {
        const m = rawOdp.match(/_(ATA|BBG|KBD|KLN|KNN|KNS|RBG|SMT|SL|WDU|WLR)_/i);
        if (m) return m[1].toUpperCase();
      }
      return '';
    };

    // Lookup pelanggan by ID untuk memperkaya data jika field tiket visit tidak lengkap
    const custMap = new Map();
    const pLen = (pelangganData || []).length;
    for (let i = 0; i < pLen; i++) {
      const p = pelangganData[i];
      const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
      if (id) {
        custMap.set(id, p);
      }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PRE-FILTER TAHAP 1: Kumpulkan HANYA pelanggan yang aktif pada selectedDateYMD
    // Mengurangi 12.670 pelanggan -> ~20-60 pelanggan (99.5% penghematan CPU)
    // ─────────────────────────────────────────────────────────────────────────
    const dayCustomers = [];
    for (let i = 0; i < pLen; i++) {
      const p = pelangganData[i];
      const tglDis = p.tanggalDismantle || p.tanggal_dismantle || '';
      const tglAkt = p.tglAktivasi || p.tgl_aktivasi || p.timestampAktivasi || '';
      const tglKen = p.tanggalKendala || p.tanggal_kendala || '';
      const tglReg = p.tanggalRegistrasi || p.tanggal_registrasi || p.createdAt || '';

      const stdDis = tglDis ? standardizeDate(tglDis) : '';
      const stdAkt = tglAkt ? standardizeDate(tglAkt) : '';
      const stdKen = tglKen ? standardizeDate(tglKen) : '';
      const stdReg = tglReg ? standardizeDate(tglReg) : '';

      const matchDis = stdDis === selectedDateYMD;
      const matchAkt = stdAkt === selectedDateYMD;
      const matchKenOrReg = (stdKen === selectedDateYMD) || (!stdKen && stdReg === selectedDateYMD);
      const matchReg = stdReg === selectedDateYMD;

      if (matchDis || matchAkt || matchKenOrReg || matchReg) {
        const sAkt = String(p.statusAktivasi || p.status_aktivasi || p.aktivasi || '').trim().toUpperCase();
        const sIkr = String(p.statusIkr || p.status_ikr || p.ikr || '').trim().toUpperCase();
        const issue = p.issueKendala || p.catatan || '';
        const pAkt = p.petugasAktivasi || p.petugas_aktivasi || '';
        const pIkr = p.petugasIkr || p.petugas_ikr || '';
        const pEmail = p.petugasEmail || p.petugas_email || '';
        const pNik = p.petugasNik || p.petugas_nik || '';
        const pRep = p.reporterKendala || p.reporter_kendala || '';

        dayCustomers.push({
          raw: p,
          stationCode: resolveItemStationCode(p),
          officers: [pNik, pEmail, pAkt, pIkr, pRep].filter(Boolean),
          matchDis,
          matchAkt,
          matchKenOrReg,
          matchReg,
          sAkt,
          sIkr,
          issue,
          stasiunVal: cleanVal(p.stasiun),
          odpVal: cleanVal(p.odpAktual || p.odp || p.kodeOdp || p.odpRencana || p.odp_aktual),
          portVal: cleanVal(p.portOdp || p.port_odp || p.port),
          snVal: cleanVal(p.snOnt || p.sn_ont || p.sn || p.serialNumber || p.noSn),
          idVal: cleanVal(p.idPelanggan || p.id_pelanggan),
          namaVal: cleanVal(p.namaPelanggan || p.nama_pelanggan),
          reasonDismantle: p.reasonDismantle,
          catatan: p.catatan
        });
      }
    }

    // Pre-filter log_visit untuk selectedDateYMD
    const dayVisits = [];
    const vLen = (visitData || []).length;
    for (let i = 0; i < vLen; i++) {
      const v = visitData[i];
      const vDate = v.timestamp || v.waktu || v.createdAt || '';
      if (vDate && standardizeDate(vDate) === selectedDateYMD) {
        const vIdCust = String(v.idPelanggan || v.id_pelanggan || '').trim().toUpperCase();
        const linkedCust = vIdCust ? custMap.get(vIdCust) : null;
        const stationCode = resolveItemStationCode(v) || (linkedCust ? resolveItemStationCode(linkedCust) : '');
        const stat = String(v.status_visit || v.status || '').trim().toUpperCase();
        const kendalaText = v.kendala || v.keterangan || v.issue || '';
        const vPet = v.petugas || '';

        dayVisits.push({
          raw: v,
          stationCode,
          petugas: vPet,
          stat,
          kendalaText,
          stasiunVal: cleanVal(v.stasiun || (linkedCust && linkedCust.stasiun)),
          odpVal: cleanVal(v.odpAktual || v.odp || v.kodeOdp || v.odp_aktual || (linkedCust && (linkedCust.odpAktual || linkedCust.odp || linkedCust.kodeOdp))),
          portVal: cleanVal(v.portOdp || v.port || v.port_odp || (linkedCust && (linkedCust.portOdp || linkedCust.port || linkedCust.port_odp))),
          snVal: cleanVal(v.snOnt || v.sn_ont || v.sn || (linkedCust && (linkedCust.snOnt || linkedCust.sn_ont || linkedCust.sn))),
          idVal: cleanVal(v.idPelanggan || v.id_pelanggan || v.id_visit || v.id || v.no_tiket),
          namaVal: cleanVal(v.namaPelanggan || v.nama_pelanggan || v.pelanggan || (linkedCust && linkedCust.namaPelanggan) || 'Pelanggan Visit')
        });
      }
    }

    // Pre-filter log_wo_dispatch untuk selectedDateYMD (+ carry-over WO aktif dari hari sebelumnya saat melihat hari ini)
    const isViewingToday = selectedDateYMD === todayYMD;
    const dayWos = [];
    const woLen = (woDispatchData || []).length;
    for (let i = 0; i < woLen; i++) {
      const wo = woDispatchData[i];
      const woDate = wo.tanggal_wo || wo.tanggalWo || wo.created_at || '';
      const stdWoDate = woDate ? standardizeDate(woDate) : '';
      const statusWo = String(wo.status_wo || wo.statusWo || 'DISPATCHED').toUpperCase();
      const tipeWo = String(wo.tipe_wo || wo.tipeWo || 'AKTIVASI').toUpperCase();
      const isActiveStatus = statusWo === 'DISPATCHED' || statusWo === 'ON PROGRESS';
      const isSameDate = Boolean(stdWoDate && stdWoDate === selectedDateYMD);
      const isCarryOverActive = isViewingToday && isActiveStatus && (!stdWoDate || stdWoDate < selectedDateYMD);

      if (isSameDate || isCarryOverActive) {
        const idVal = cleanVal(wo.id_pelanggan || wo.idPelanggan);
        if (isCarryOverActive && idVal !== '-') {
          const linkedCust = custMap.get(idVal.toUpperCase());
          if (linkedCust) {
            const custAkt = String(linkedCust.statusAktivasi || linkedCust.status_aktivasi || linkedCust.aktivasi || '').trim().toUpperCase();
            if (tipeWo === 'DISMANTLE' && (custAkt === 'DISMANTLED' || custAkt === 'DISMANTLE')) continue;
            if (tipeWo === 'AKTIVASI' && (custAkt === 'AKTIF' || custAkt === 'SUDAH')) continue;
          }
        }
        const stationCode = resolveItemStationCode(wo);
        const woOfficer = wo.petugas || wo.petugas_username || '';

        dayWos.push({
          raw: wo,
          stationCode,
          officer: woOfficer,
          statusWo,
          tipeWo,
          stdWoDate,
          isCarryOverActive,
          idVal,
          namaVal: cleanVal(wo.nama_pelanggan || wo.namaPelanggan),
          stasiunVal: cleanVal(wo.stasiun),
          odpVal: cleanVal(wo.odp),
          portVal: cleanVal(wo.port),
          snVal: cleanVal(wo.sn_ont || wo.snOnt),
          tindakan: wo.tindakan,
          catatan: wo.catatan,
          alasan_dismantle: wo.alasan_dismantle,
          catatan_kendala: wo.catatan_kendala
        });
      }
    }

    // Evaluasi metrik tim terhadap subset data harian yang sudah ter-filter
    allTeamsFlat.forEach(team => {
      const members = team.anggota || [];
      const hasStations = team.stasiunList && team.stasiunList.length > 0;

      const isTeamAssigned = (officers) => {
        for (let i = 0; i < officers.length; i++) {
          const off = officers[i];
          for (let j = 0; j < members.length; j++) {
            if (isMatchMemberFast(off, members[j])) return true;
          }
        }
        return false;
      };

      // 1. Aktivasi Selesai pada hari ini
      const aktivasiList = [];
      // 2. Dismantle Selesai pada hari ini
      const dismantleList = [];
      // 3. Pending (Reschedule / Janji Pasang) pada hari ini
      const pendingList = [];
      // 4. Kendala (Batal / Issue Lapangan) pada hari ini
      const kendalaList = [];
      // 5. Outstanding / On Progress hari ini
      const outstandingList = [];
      // 6. Visit Gangguan Selesai pada hari ini
      const visitList = [];

      // Evaluasi dayCustomers
      for (let i = 0; i < dayCustomers.length; i++) {
        const item = dayCustomers[i];
        if (item.stationCode && hasStations && !team.stasiunList.includes(item.stationCode)) {
          continue;
        }
        if (!isTeamAssigned(item.officers)) continue;

        const stasiunVal = item.stasiunVal !== '-' ? item.stasiunVal : cleanVal(team.stasiun);

        // Dismantle hari ini
        if ((item.sAkt.includes('DISMANTLE') || item.sIkr.includes('DISMANTLE') || item.raw.tanggalDismantle || item.raw.tanggal_dismantle) && item.matchDis) {
          dismantleList.push({
            id: item.idVal,
            tipe: 'Dismantle',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: cleanVal(item.reasonDismantle, 'Dismantle selesai')
          });
        }
        // Aktivasi Baru Selesai hari ini
        else if ((item.sAkt === 'SUDAH' || item.sAkt === 'AKTIF' || item.sIkr === 'SUDAH') && item.matchAkt) {
          aktivasiList.push({
            id: item.idVal,
            tipe: 'Aktivasi',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: 'Aktivasi berhasil'
          });
        }
        // Pending / Kendala hari ini
        else if ((item.sAkt === 'PENDING' || item.sIkr === 'PENDING' || item.sAkt === 'KENDALA' || item.sIkr === 'KENDALA') && item.matchKenOrReg) {
          const isPendingText = /minta\s*(di)?pasang|reschedule|pending|tunda|bulan depan|awal bulan|tgl \d|tanggal \d|nunggu/i.test(item.issue);
          const isPending = (item.sAkt === 'PENDING' || item.sIkr === 'PENDING') || isPendingText;

          if (isPending) {
            pendingList.push({
              id: item.idVal,
              tipe: 'Pending Pasang',
              nama: item.namaVal,
              stasiun: stasiunVal,
              odp: item.odpVal,
              portOdp: item.portVal,
              snOnt: item.snVal,
              keterangan: item.issue || cleanVal(item.catatan, 'Pending reschedule')
            });
          } else {
            kendalaList.push({
              id: item.idVal,
              tipe: 'Kendala Aktivasi',
              nama: item.namaVal,
              stasiun: stasiunVal,
              odp: item.odpVal,
              portOdp: item.portVal,
              snOnt: item.snVal,
              keterangan: item.issue || 'Kendala lapangan'
            });
          }
        }
        // Outstanding (Terjadwal / Registrasi hari ini yang masih proses)
        else if ((item.sAkt === 'WAITING' || item.sAkt === 'IN PROGRESS' || item.sAkt === 'OPEN' || item.sIkr === 'WAITING') && item.matchReg) {
          outstandingList.push({
            id: item.idVal,
            tipe: 'Aktivasi Baru (Proses)',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: 'Belum aktivasi'
          });
        }
      }

      // Evaluasi dayVisits
      for (let i = 0; i < dayVisits.length; i++) {
        const item = dayVisits[i];
        if (item.stationCode && hasStations && !team.stasiunList.includes(item.stationCode)) {
          continue;
        }
        let assigned = false;
        for (let j = 0; j < members.length; j++) {
          if (isMatchMemberFast(item.petugas, members[j])) {
            assigned = true;
            break;
          }
        }
        if (!assigned) continue;

        const stasiunVal = item.stasiunVal !== '-' ? item.stasiunVal : cleanVal(team.stasiun);

        if (item.stat === 'CLOSED' || item.stat === 'RESOLVED' || item.stat === 'SELESAI' || item.stat === 'DONE') {
          visitList.push({
            id: item.idVal,
            tipe: 'Visit Gangguan',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: item.kendalaText || 'Visit selesai'
          });
        } else if (item.stat === 'PENDING') {
          pendingList.push({
            id: item.idVal,
            tipe: 'Visit Pending',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: item.kendalaText || 'Visit tertunda'
          });
        } else if (item.stat === 'KENDALA') {
          kendalaList.push({
            id: item.idVal,
            tipe: 'Visit Kendala',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: item.kendalaText || 'Kendala visit'
          });
        } else {
          // OPEN / IN PROGRESS
          outstandingList.push({
            id: item.idVal,
            tipe: 'Visit Gangguan (Proses)',
            nama: item.namaVal,
            stasiun: stasiunVal,
            odp: item.odpVal,
            portOdp: item.portVal,
            snOnt: item.snVal,
            keterangan: item.kendalaText || 'Dalam pengerjaan'
          });
        }
      }

      // Evaluasi dayWos (dengan set ID untuk O(1) deduplication)
      const aktivasiIdSet = new Set(aktivasiList.map(a => a.id));
      const dismantleIdSet = new Set(dismantleList.map(d => d.id));
      const visitIdSet = new Set(visitList.map(v => v.id));
      const pendingIdSet = new Set(pendingList.map(p => p.id));
      const kendalaIdSet = new Set(kendalaList.map(k => k.id));
      const outstandingIdSet = new Set(outstandingList.map(o => o.id));

      for (let i = 0; i < dayWos.length; i++) {
        const item = dayWos[i];
        if (item.stationCode && hasStations && !team.stasiunList.includes(item.stationCode)) {
          continue;
        }
        let assigned = false;
        for (let j = 0; j < members.length; j++) {
          if (isMatchMemberFast(item.officer, members[j])) {
            assigned = true;
            break;
          }
        }
        if (!assigned) continue;

        const stasiunVal = item.stasiunVal !== '-' ? item.stasiunVal : cleanVal(team.stasiun);
        const idVal = item.idVal;
        const statusWo = item.statusWo;
        const tipeWo = item.tipeWo;

        if (statusWo === 'DONE' || statusWo === 'SELESAI') {
          if (tipeWo === 'AKTIVASI') {
            if (!aktivasiIdSet.has(idVal)) {
              aktivasiIdSet.add(idVal);
              aktivasiList.push({
                id: idVal,
                tipe: 'Aktivasi (WO)',
                nama: item.namaVal,
                stasiun: stasiunVal,
                odp: item.odpVal,
                portOdp: item.portVal,
                snOnt: item.snVal,
                keterangan: cleanVal(item.tindakan, 'Aktivasi berhasil')
              });
            }
          } else if (tipeWo === 'DISMANTLE') {
            if (!dismantleIdSet.has(idVal)) {
              dismantleIdSet.add(idVal);
              dismantleList.push({
                id: idVal,
                tipe: 'Dismantle (WO)',
                nama: item.namaVal,
                stasiun: stasiunVal,
                odp: item.odpVal,
                portOdp: item.portVal,
                snOnt: item.snVal,
                keterangan: cleanVal(item.catatan || item.alasan_dismantle, 'Dismantle selesai')
              });
            }
          } else if (tipeWo === 'VISIT') {
            if (!visitIdSet.has(idVal)) {
              visitIdSet.add(idVal);
              visitList.push({
                id: idVal,
                tipe: 'Visit Gangguan (WO)',
                nama: item.namaVal,
                stasiun: stasiunVal,
                odp: item.odpVal,
                portOdp: item.portVal,
                snOnt: item.snVal,
                keterangan: cleanVal(item.tindakan || item.catatan, 'Visit selesai')
              });
            }
          }
        } else if (statusWo === 'PENDING') {
          if (!pendingIdSet.has(idVal)) {
            pendingIdSet.add(idVal);
            pendingList.push({
              id: idVal,
              tipe: `Pending ${toProperCase(tipeWo)}`,
              nama: item.namaVal,
              stasiun: stasiunVal,
              odp: item.odpVal,
              portOdp: item.portVal,
              snOnt: item.snVal,
              keterangan: cleanVal(item.catatan_kendala || item.catatan, 'Pending reschedule')
            });
          }
        } else if (statusWo === 'KENDALA') {
          const isPendingWo = /minta\s*(di)?pasang|reschedule|pending|tunda|bulan depan|awal bulan|tgl \d|tanggal \d|nunggu/i.test(item.catatan_kendala || item.catatan || '');
          if (isPendingWo) {
            if (!pendingIdSet.has(idVal)) {
              pendingIdSet.add(idVal);
              pendingList.push({
                id: idVal,
                tipe: `Pending ${toProperCase(tipeWo)}`,
                nama: item.namaVal,
                stasiun: stasiunVal,
                odp: item.odpVal,
                portOdp: item.portVal,
                snOnt: item.snVal,
                keterangan: cleanVal(item.catatan_kendala || item.catatan, 'Pending reschedule')
              });
            }
          } else {
            if (!kendalaIdSet.has(idVal)) {
              kendalaIdSet.add(idVal);
              kendalaList.push({
                id: idVal,
                tipe: `Kendala ${toProperCase(tipeWo)}`,
                nama: item.namaVal,
                stasiun: stasiunVal,
                odp: item.odpVal,
                portOdp: item.portVal,
                snOnt: item.snVal,
                keterangan: cleanVal(item.catatan_kendala || item.catatan, 'Kendala lapangan')
              });
            }
          }
        } else {
          // Status: DISPATCHED / ON PROGRESS
          if (!outstandingIdSet.has(idVal)) {
            outstandingIdSet.add(idVal);
            const hasTechProgress = Boolean(item.raw?.last_progress_at && item.raw?.last_progress_type && item.tindakan);
            const progNote = hasTechProgress ? `Update Lapangan: ${item.tindakan}` : 'Belum ada update lapangan';
            const carryPrefix = item.isCarryOverActive && item.stdWoDate ? `[Order ${item.stdWoDate}] ` : '';
            outstandingList.push({
              id: idVal,
              tipe: `WO ${toProperCase(tipeWo)} (Proses)`,
              nama: item.namaVal,
              stasiun: stasiunVal,
              odp: item.odpVal,
              portOdp: item.portVal,
              snOnt: item.snVal,
              keterangan: `${carryPrefix}${progNote}`
            });
          }
        }
      }

      const nAktivasi = aktivasiList.length;
      const nVisit = visitList.length;
      const nDismantle = dismantleList.length;
      const nPending = pendingList.length;
      const nKendala = kendalaList.length;
      const nOutstanding = outstandingList.length;

      // Total WO = Aktivasi + Visit + Dismantle + Pending + Kendala + Outstanding
      const totalWO = nAktivasi + nVisit + nDismantle + nPending + nKendala + nOutstanding;
      const totalSelesai = nAktivasi + nVisit + nDismantle;

      // Persentase performansi
      const prodVal = totalWO > 0 ? (totalSelesai / totalWO) * 100 : 0;
      const prodStr = totalWO > 0 ? `${prodVal.toFixed(1).replace('.', ',')}%` : '-';

      map[team.id] = {
        totalWO,
        aktivasi: nAktivasi,
        visit: nVisit,
        dismantle: nDismantle,
        pending: nPending,
        kendala: nKendala,
        outstanding: nOutstanding,
        selesai: totalSelesai,
        prodVal,
        prodStr,
        records: {
          aktivasi: aktivasiList,
          visit: visitList,
          dismantle: dismantleList,
          pending: pendingList,
          kendala: kendalaList,
          outstanding: outstandingList
        }
      };
    });

    return map;
  }, [allTeamsFlat, pelangganData, visitData, woDispatchData, selectedDateYMD, todayYMD, stationNameToCodeMap]);

  // Grand Total Ringkasan Semua Stasiun
  const grandTotal = useMemo(() => {
    let wo = 0, akt = 0, vis = 0, dis = 0, pnd = 0, kdl = 0, out = 0, sel = 0;
    allTeamsFlat.forEach(t => {
      const m = teamMetricsMap[t.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, selesai: 0 };
      wo += m.totalWO;
      akt += m.aktivasi;
      vis += m.visit;
      dis += m.dismantle;
      pnd += m.pending;
      kdl += (m.kendala || 0);
      out += m.outstanding;
      sel += m.selesai;
    });
    const avgProd = wo > 0 ? (sel / wo) * 100 : 0;
    return {
      wo,
      akt,
      vis,
      dis,
      pnd,
      kdl,
      out,
      sel,
      prodStr: wo > 0 ? `${avgProd.toFixed(1).replace('.', ',')}%` : '0,0%'
    };
  }, [allTeamsFlat, teamMetricsMap]);

  // Export ke Excel (.xlsx) dengan kolom terpisah Sektor, Kategori, Team Leader, dan Stasiun
  const handleExportExcel = () => {
    try {
      const exportData = [];
      exportData.push(['REKAP MONITORING PERFORMANSI TIM LAPANGAN']);
      exportData.push([`Tanggal: ${formattedSelectedDate} (${selectedDateYMD})`]);
      exportData.push([]);
      exportData.push(['SEKTOR', 'SPV SITE', 'KATEGORI', 'TEAM LEADER', 'STASIUN', 'TIM TEKNISI', 'TOTAL WO', 'AKTIVASI', 'VISIT', 'DISMANTLE', 'PENDING', 'KENDALA', 'OUTSTANDING', 'PERFORMANSI']);

      allTeamsFlat.forEach(tm => {
        const m = teamMetricsMap[tm.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, prodStr: '-' };
        exportData.push([
          tm.sektor || '-',
          tm.spvSite || '-',
          tm.track === 'ASSURANCE' ? 'Assurance' : 'Provisioning',
          tm.teamLeader || '-',
          tm.stasiun || '-',
          tm.nama,
          m.totalWO,
          m.aktivasi,
          m.visit,
          m.dismantle,
          m.pending,
          m.kendala || 0,
          m.outstanding,
          m.prodStr
        ]);
      });

      exportData.push([]);
      exportData.push(['GRAND TOTAL', '', '', '', '', '', grandTotal.wo, grandTotal.akt, grandTotal.vis, grandTotal.dis, grandTotal.pnd, grandTotal.kdl, grandTotal.out, grandTotal.prodStr]);

      const ws = XLSX.utils.aoa_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Performansi Tim');
      XLSX.writeFile(wb, `Performansi_Tim_${selectedDateYMD}.xlsx`);
      showToast('File Excel berhasil diekspor!', 'success');
    } catch (e) {
      console.error(e);
      showToast('Gagal ekspor Excel: ' + e.message, 'error');
    }
  };

  // Salin Format Laporan Operasional Telegram
  const handleCopyTelegram = (tm, stasiunName, teamLeader) => {
    const m = teamMetricsMap[tm.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, outstanding: 0, prodStr: '-' };
    const sektorName = getClusterSektor({ stasiun: stasiunName });

    const rec = m.records || {};
    const allTasks = [
      ...(rec.aktivasi || []),
      ...(rec.visit || []),
      ...(rec.dismantle || []),
      ...(rec.pending || []),
      ...(rec.outstanding || [])
    ];

    let rincianText = '';
    if (allTasks.length > 0) {
      rincianText = `\n📋 *RINCIAN PEKERJAAN (${allTasks.length}):*\n` +
        allTasks.map((t, idx) => {
          let line = `${idx + 1}. [${t.tipe}] *${t.nama}* (ID: ${t.id})\n` +
            `   • Stasiun: ${t.stasiun}\n` +
            `   • ODP: ${t.odp}${t.portOdp && t.portOdp !== '-' ? ` (Port ${t.portOdp})` : ''}\n` +
            `   • SN ONT: ${t.snOnt}`;
          if (t.keterangan && t.keterangan !== '-') {
            line += `\n   • Ket: ${t.keterangan}`;
          }
          return line;
        }).join('\n\n') + `\n----------------------------------------\n`;
    }

    const text = `📊 *LAPORAN HARIAN TIM LAPANGAN*\n` +
      `📅 *Tanggal:* ${formattedSelectedDate}\n` +
      `👤 *Team Leader:* ${teamLeader || '-'}\n` +
      (sektorName ? `🗺️ *Sektor:* Sektor ${sektorName}\n` : '') +
      `🚉 *Stasiun:* ${stasiunName}\n` +
      `👥 *Tim:* ${tm.nama}\n` +
      `----------------------------------------\n` +
      `• *Total WO:* ${m.totalWO}\n` +
      `• *Aktivasi:* ${m.aktivasi}\n` +
      `• *Visit:* ${m.visit}\n` +
      `• *Dismantle:* ${m.dismantle}\n` +
      `• *Pending:* ${m.pending}\n` +
      `• *Outstanding:* ${m.outstanding}\n` +
      `• *Performansi:* ${m.prodStr}\n` +
      `----------------------------------------\n` +
      rincianText +
      `_Starlite OpsTracker_`;

    navigator.clipboard.writeText(text).then(() => {
      showToast(`Laporan ${tm.nama} disalin ke clipboard!`, 'success');
    }).catch(() => {
      showToast('Gagal menyalin teks.', 'error');
    });
  };

  // Tangkap gambar tabel dan salin langsung ke clipboard untuk WhatsApp
  const handleCaptureSnapshot = async () => {
    if (!snapshotRef.current || isCapturing) return;
    setIsCapturing(true);
    showToast('Sedang membuat snapshot tabel...', 'info');

    let offscreenContainer = null;

    try {
      const originalNode = snapshotRef.current;

      // 1. Buat salinan (clone) elemen secara terisolasi agar tampilan asli di layar user TIDAK BERUBAH SAMA SEKALI
      const clone = originalNode.cloneNode(true);
      clone.classList.add('is-capturing-snapshot');
      clone.style.width = '1240px';
      clone.style.maxWidth = '1240px';
      clone.style.minWidth = '1240px';
      clone.style.position = 'relative';
      clone.style.boxSizing = 'border-box';
      clone.style.backgroundColor = '#f8fafc';

      // Pastikan semua scrollbar dihilangkan di dalam klon
      clone.querySelectorAll('*').forEach(el => {
        el.style.scrollbarWidth = 'none';
      });
      // Hanya overflow-x-auto pada tabel yang dibuat visible agar bebas scrollbar
      clone.querySelectorAll('.overflow-x-auto, .custom-scrollbar').forEach(el => {
        el.style.overflow = 'visible';
        el.style.overflowX = 'visible';
        el.style.overflowY = 'visible';
      });
      // Pastikan card stasiun memotong (clip) sudut header tabel melengkung rapi di dalam card
      clone.querySelectorAll('.snapshot-card').forEach(el => {
        el.style.overflow = 'hidden';
        el.style.borderRadius = '16px';
      });
      clone.querySelectorAll('.snapshot-grid-container').forEach(el => {
        el.style.display = 'flex';
        el.style.flexDirection = 'column';
        el.style.gap = '14px';
      });
      clone.querySelectorAll('.snapshot-sector-split').forEach(el => {
        if (el.children.length >= 2) {
          el.style.display = 'grid';
          el.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
          el.style.alignItems = 'stretch';
        }
      });

      // 2. Tempatkan klon jauh di luar layar (-99999px) sehingga user tidak melihat apa pun
      offscreenContainer = document.createElement('div');
      offscreenContainer.style.position = 'fixed';
      offscreenContainer.style.left = '-99999px';
      offscreenContainer.style.top = '0';
      offscreenContainer.style.width = '1240px';
      offscreenContainer.style.zIndex = '-9999';
      offscreenContainer.style.overflow = 'visible';
      offscreenContainer.style.opacity = '1';
      offscreenContainer.appendChild(clone);
      document.body.appendChild(offscreenContainer);

      // Beri waktu 80ms agar DOM selesai menghitung layout pada elemen klon offscreen
      await new Promise(r => setTimeout(r, 80));

      const actualWidth = 1240;
      const actualHeight = clone.scrollHeight || clone.offsetHeight;

      const blob = await toBlob(clone, {
        backgroundColor: '#f8fafc',
        pixelRatio: 2, // Resolusi tinggi (tajam dan jernih di WA)
        cacheBust: true,
        skipFonts: true, // Mencegah akses ke stylesheet eksternal (menghindari SecurityError leaflet.css)
        fontEmbedCSS: '', // Mencegah looping parsing cssRules eksternal
        width: actualWidth,
        height: actualHeight,
        style: {
          width: `${actualWidth}px`,
          height: `${actualHeight}px`,
          overflow: 'visible'
        }
      });

      if (!blob) {
        throw new Error('Gagal memproses gambar snapshot.');
      }

      let isCopied = false;
      // Coba salin gambar langsung ke Clipboard sistem sebagai image/png
      if (navigator.clipboard && window.ClipboardItem) {
        try {
          if (typeof window !== 'undefined' && window.focus) {
            window.focus();
          }
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob })
          ]);
          isCopied = true;
          showToast('✅ Snapshot disalin! Silakan langsung Paste (Ctrl+V).', 'success');
        } catch (clipErr) {
          console.warn('Clipboard direct copy dibatasi browser (misal jendela inspect aktif):', clipErr);
        }
      }

      // Fallback unduh otomatis jika browser membatasi direct clipboard copy
      if (!isCopied) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Monitoring_Tim_${selectedDateYMD}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast('Gambar snapshot berhasil diunduh ke komputer Anda.', 'info');
      }
    } catch (err) {
      console.error('Snapshot error:', err);
      showToast('Gagal membuat snapshot: ' + err.message, 'error');
    } finally {
      // Bersihkan container klon offscreen dari DOM
      if (offscreenContainer && offscreenContainer.parentNode) {
        document.body.removeChild(offscreenContainer);
      }
      setIsCapturing(false);
    }
  };

  // =========================================================================
  // FUNGSI RENDER TABEL PER KATEGORI SEKTOR (PROVISIONING / ASSURANCE)
  // =========================================================================
  const renderTrackTable = (rows, trackType, cardSektor) => {
    const isProv = trackType === 'PROVISIONING';
    const trackLabel = isProv ? 'Provisioning' : 'Assurance';
    const pillClass = isProv
      ? 'bg-sky-50 text-sky-700 border-sky-200/80'
      : 'bg-indigo-50 text-indigo-700 border-indigo-200/80';

    let subWO = 0, subAkt = 0, subVis = 0, subDis = 0, subPnd = 0, subKdl = 0, subOut = 0, subSel = 0;
    const distinctTLs = [];
    const tlSet = new Set();

    rows.forEach(r => {
      const m = teamMetricsMap[r.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, selesai: 0 };
      subWO += m.totalWO;
      subAkt += m.aktivasi;
      subVis += m.visit;
      subDis += m.dismantle;
      subPnd += m.pending;
      subKdl += (m.kendala || 0);
      subOut += m.outstanding;
      subSel += m.selesai;

      const tlName = String(r.resolvedTL || '').trim();
      if (tlName && !tlSet.has(tlName.toLowerCase())) {
        tlSet.add(tlName.toLowerCase());
        distinctTLs.push(tlName);
      }
    });

    const subAvgProd = subWO > 0 ? (subSel / subWO) * 100 : 0;
    const subProdStr = subWO > 0 ? `${subAvgProd.toFixed(1).replace('.', ',')}%` : '-';
    const hasMultipleTLs = distinctTLs.length > 1;
    const headerTLText = distinctTLs.length > 0 ? distinctTLs.join(' & ') : '-';

    // Hitung rowSpan berurutan untuk kolom Stasiun (dalam grup TL yang sama)
    const stSpanMap = new Map();
    for (let i = 0; i < rows.length; i++) {
      const curTl = String(rows[i].resolvedTL || '-').trim().toLowerCase();
      const prevTl = i > 0 ? String(rows[i - 1].resolvedTL || '-').trim().toLowerCase() : null;
      const curSt = String(rows[i].resolvedStasiun || '-').trim().toLowerCase();
      const prevSt = i > 0 ? String(rows[i - 1].resolvedStasiun || '-').trim().toLowerCase() : null;
      if (i === 0 || curTl !== prevTl || curSt !== prevSt) {
        let span = 1;
        while (
          i + span < rows.length &&
          String(rows[i + span].resolvedTL || '-').trim().toLowerCase() === curTl &&
          String(rows[i + span].resolvedStasiun || '-').trim().toLowerCase() === curSt
        ) {
          span++;
        }
        stSpanMap.set(i, span);
      }
    }

    const footerBg = isProv
      ? 'bg-sky-50/45 text-slate-800 border-t border-sky-200/70'
      : 'bg-indigo-50/45 text-slate-800 border-t border-indigo-200/70';

    return (
      <div className="min-w-0 h-full flex flex-col bg-white">
        {/* Sub-header Kategori: Pill Provisioning / Assurance + TL di atas tabel */}
        <div className="px-3 py-2 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className={`inline-flex items-center px-2 py-1 rounded-md text-[10.5px] font-extrabold border uppercase tracking-wide shrink-0 leading-none ${pillClass}`}>
              {trackLabel}
            </span>
            <span className="text-[11.5px] font-semibold text-slate-500 truncate" title={`Team Leader ${trackLabel}: ${headerTLText}`}>
              TL: <strong className="font-bold text-slate-900">{headerTLText}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10.5px] font-semibold text-slate-500 tabular-nums shrink-0">
            <span>{rows.length} Tim</span>
            <span>•</span>
            <span>WO: <strong className="text-blue-700 font-bold">{subWO}</strong></span>
            <span>•</span>
            <span className={`font-bold ${subWO === 0 ? 'text-slate-600' : subAvgProd >= 80 ? 'text-emerald-700' : subAvgProd >= 50 ? 'text-amber-700' : 'text-rose-700'}`}>
              Prod {subProdStr}
            </span>
          </div>
        </div>

        {/* Mobile Card List (< sm) */}
        <div className="sm:hidden p-2.5 space-y-2 bg-slate-50/40">
          {rows.map((tm, rIdx) => {
            const m = teamMetricsMap[tm.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, prodVal: 0, prodStr: '-' };
            const memberText = (tm.anggota || []).map(a => (a.nama || '').trim() || getMemberUsername(a)).filter(Boolean).join(' - ');

            return (
              <div key={tm.id || rIdx} className="bg-white rounded-xl border border-slate-200/80 p-2.5 shadow-2xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-extrabold text-slate-900">{tm.resolvedStasiun}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-[11px] font-bold text-slate-700 uppercase">{tm.nama}</span>
                      {hasMultipleTLs && (
                        <span className="text-[10px] text-slate-500 font-medium">
                          (TL: <strong className="text-slate-700">{tm.resolvedTL || '-'}</strong>)
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500 leading-snug mt-0.5 break-words">
                      {memberText || '-'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {m.totalWO > 0 ? (
                      <button
                        type="button"
                        onClick={() => setDetailModal({ isOpen: true, teamData: { ...tm, ...m, stasiun: tm.resolvedStasiun, teamLeader: tm.resolvedTL || '-', sektor: cardSektor }, activeTab: 'semua' })}
                        className="inline-flex items-center px-2 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 font-bold text-[10px] leading-none tabular-nums cursor-pointer"
                      >
                        WO: {m.totalWO}
                      </button>
                    ) : (
                      <span className="inline-flex items-center px-2 py-1 rounded-full bg-slate-50 text-slate-400 border border-slate-200/70 font-semibold text-[10px] leading-none tabular-nums">
                        WO: 0
                      </span>
                    )}
                    {m.totalWO > 0 && (
                      <span className={`inline-flex items-center px-2 py-1 rounded-full font-bold text-[10px] leading-none border tabular-nums ${getProdBadgeClass(m.prodVal, true)}`}>
                        {m.prodStr}
                      </span>
                    )}
                  </div>
                </div>

                {/* Mini Grid 6 Metrik (Tanpa Scroll Horizontal) */}
                <div className="grid grid-cols-6 gap-1 pt-1.5 border-t border-slate-100 text-center tabular-nums">
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Akt</div>
                    <div className={`text-[11px] font-bold ${m.aktivasi > 0 ? 'text-emerald-600' : 'text-slate-300'}`}>{m.aktivasi > 0 ? m.aktivasi : '-'}</div>
                  </div>
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Vis</div>
                    <div className={`text-[11px] font-bold ${m.visit > 0 ? 'text-indigo-600' : 'text-slate-300'}`}>{m.visit > 0 ? m.visit : '-'}</div>
                  </div>
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Dis</div>
                    <div className={`text-[11px] font-bold ${m.dismantle > 0 ? 'text-rose-600' : 'text-slate-300'}`}>{m.dismantle > 0 ? m.dismantle : '-'}</div>
                  </div>
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Pnd</div>
                    <div className={`text-[11px] font-bold ${m.pending > 0 ? 'text-amber-700' : 'text-slate-300'}`}>{m.pending > 0 ? m.pending : '-'}</div>
                  </div>
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Kdl</div>
                    <div className={`text-[11px] font-bold ${m.kendala > 0 ? 'text-rose-700' : 'text-slate-300'}`}>{m.kendala > 0 ? m.kendala : '-'}</div>
                  </div>
                  <div className="bg-slate-50/80 rounded-md py-1">
                    <div className="text-[8.5px] font-bold text-slate-400 uppercase">Out</div>
                    <div className={`text-[11px] font-bold ${m.outstanding > 0 ? 'text-slate-700' : 'text-slate-300'}`}>{m.outstanding > 0 ? m.outstanding : '-'}</div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Subtotal Ringkas Mobile */}
          <div className={`rounded-xl px-3 py-2.5 space-y-1.5 text-[10.5px] font-bold tabular-nums border border-slate-200/70 ${footerBg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="uppercase tracking-tight font-extrabold text-slate-800 whitespace-nowrap">
                Subtotal {trackLabel}
              </span>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold leading-none border ${getProdBadgeClass(subAvgProd, subWO > 0)}`}>
                Prod {subProdStr}
              </span>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap pt-1.5 border-t border-slate-200/60 text-[10.5px]">
              <span className="text-blue-700">WO: <strong>{subWO}</strong></span>
              {subAkt > 0 && <span className="text-emerald-700">Akt: <strong>{subAkt}</strong></span>}
              {subVis > 0 && <span className="text-indigo-700">Vis: <strong>{subVis}</strong></span>}
              {subDis > 0 && <span className="text-rose-700">Dis: <strong>{subDis}</strong></span>}
              {subPnd > 0 && <span className="text-amber-700">Pnd: <strong>{subPnd}</strong></span>}
              {subKdl > 0 && <span className="text-rose-700">Kdl: <strong>{subKdl}</strong></span>}
              {subOut > 0 && <span className="text-slate-700">Out: <strong>{subOut}</strong></span>}
            </div>
          </div>
        </div>

        {/* Desktop Table (>= sm) */}
        <div className="hidden sm:flex overflow-x-auto custom-scrollbar flex-1 flex-col">
          <table className="w-full h-full text-left border-collapse text-xs font-sans">
            <thead className="sticky top-0 z-10 select-none bg-slate-50/80 text-slate-500 font-semibold text-[10.5px] uppercase tracking-wider border-b border-slate-200/80">
              <tr>
                <th className="px-2.5 py-2 w-28 min-w-[92px] max-w-[118px] text-left border-r border-slate-200/70">
                  Stasiun
                </th>
                <th className="px-2 py-2 min-w-[115px] text-left border-r border-slate-200/70">
                  Tim Teknisi
                </th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Total Work Order">WO</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Aktivasi Selesai">Akt</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Visit Selesai">Vis</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Dismantle Selesai">Dis</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Pending">Pnd</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Kendala">Kdl</th>
                <th className="px-0.5 py-2 w-6 text-center border-r border-slate-200/70" title="Outstanding">Out</th>
                <th className="px-1 py-2 w-11 text-center" title="Pencapaian Performansi">Prod</th>
              </tr>
            </thead>

            <tbody className="text-slate-800 font-medium text-xs divide-y divide-slate-100">
              {rows.map((tm, rIdx) => {
                const m = teamMetricsMap[tm.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, prodVal: 0, prodStr: '-' };
                const stSpan = stSpanMap.get(rIdx);
                const memberText = (tm.anggota || []).map(a => (a.nama || '').trim() || getMemberUsername(a)).filter(Boolean).join(' - ');

                return (
                  <tr key={tm.id || rIdx} className="hover:bg-slate-50/70 transition-colors">
                    {stSpan && (
                      <td
                        rowSpan={stSpan}
                        className="px-2.5 py-2 border-r border-slate-100 bg-white align-top max-w-[118px]"
                      >
                        <div className="font-bold text-slate-900 text-[11.5px] leading-snug truncate" title={tm.resolvedStasiun}>
                          {tm.resolvedStasiun}
                        </div>
                        {hasMultipleTLs && (
                          <div
                            className="mt-0.5 text-[10px] font-medium text-slate-500 leading-snug truncate"
                            title={`TL ${trackLabel}: ${tm.resolvedTL || '-'}`}
                          >
                            TL: <span className="text-slate-700 font-semibold">{tm.resolvedTL || '-'}</span>
                          </div>
                        )}
                      </td>
                    )}

                    <td className="px-2 py-2 border-r border-slate-100">
                      <div className="font-semibold text-slate-800 text-[11.5px] uppercase tracking-tight break-words leading-snug" title={tm.nama}>
                        {tm.nama}
                      </div>
                      <div
                        className="text-[10.5px] font-medium text-slate-500 leading-snug mt-0.5 break-words"
                        title={(tm.anggota || []).map(getMemberUsername).filter(Boolean).join(' • ')}
                      >
                        {memberText || '-'}
                      </div>
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-xs tabular-nums">
                      {m.totalWO > 0 ? (
                        <button
                          type="button"
                          onClick={() => setDetailModal({ isOpen: true, teamData: { ...tm, ...m, stasiun: tm.resolvedStasiun, teamLeader: tm.resolvedTL || '-', sektor: cardSektor }, activeTab: 'semua' })}
                          className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded hover:bg-blue-50 text-blue-700 hover:text-blue-800 font-bold text-xs underline decoration-blue-300/80 underline-offset-2 transition-colors cursor-pointer"
                          title="Klik untuk melihat rincian tugas / WO hari ini"
                        >
                          {m.totalWO}
                        </button>
                      ) : (
                        <span className="inline-flex items-center justify-center min-w-[22px] h-5 text-slate-300 font-normal">-</span>
                      )}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-emerald-600 text-xs tabular-nums">
                      {m.aktivasi > 0 ? m.aktivasi : <span className="text-slate-300 font-normal">-</span>}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-indigo-600 text-xs tabular-nums">
                      {m.visit > 0 ? m.visit : <span className="text-slate-300 font-normal">-</span>}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-rose-600 text-xs tabular-nums">
                      {m.dismantle > 0 ? m.dismantle : <span className="text-slate-300 font-normal">-</span>}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-amber-700 text-xs tabular-nums">
                      {m.pending > 0 ? (
                        <span className="inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-md bg-amber-50 text-amber-700 font-bold text-[10.5px] leading-none border border-amber-200/70">
                          {m.pending}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center min-w-[22px] h-5 text-slate-300 font-normal">-</span>
                      )}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-rose-700 text-xs tabular-nums">
                      {m.kendala > 0 ? (
                        <span className="inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-md bg-rose-50 text-rose-700 font-bold text-[10.5px] leading-none border border-rose-200/70">
                          {m.kendala}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center min-w-[22px] h-5 text-slate-300 font-normal">-</span>
                      )}
                    </td>

                    <td className="px-1 py-2 text-center border-r border-slate-100 font-semibold text-slate-700 text-xs tabular-nums">
                      {m.outstanding > 0 ? (
                        <span className="inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-md bg-slate-100 text-slate-700 font-bold text-[10.5px] leading-none border border-slate-200/80">
                          {m.outstanding}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center min-w-[22px] h-5 text-slate-300 font-normal">-</span>
                      )}
                    </td>

                    <td className="px-1 py-2 text-center font-semibold text-xs tabular-nums">
                      {m.totalWO > 0 ? (
                        <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full font-bold text-[10.5px] leading-none border ${getProdBadgeClass(m.prodVal, m.totalWO > 0)}`}>
                          {m.prodStr}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center px-2 py-0.5 border border-transparent text-slate-300 font-normal text-[10.5px] leading-none">{m.prodStr}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            <tfoot>
              <tr className={`font-bold text-[11px] tabular-nums ${footerBg}`}>
                <td colSpan={2} className="px-2.5 py-1.5 text-left border-r border-slate-200/60 uppercase tracking-tight">
                  Subtotal {trackLabel}
                </td>
                <td className="px-1 py-1.5 text-center text-blue-700 border-r border-slate-200/60">{subWO > 0 ? subWO : '-'}</td>
                <td className="px-1 py-1.5 text-center text-emerald-700 border-r border-slate-200/60">{subAkt > 0 ? subAkt : '-'}</td>
                <td className="px-1 py-1.5 text-center text-indigo-700 border-r border-slate-200/60">{subVis > 0 ? subVis : '-'}</td>
                <td className="px-1 py-1.5 text-center text-rose-700 border-r border-slate-200/60">{subDis > 0 ? subDis : '-'}</td>
                <td className="px-1 py-1.5 text-center text-amber-700 border-r border-slate-200/60">{subPnd > 0 ? subPnd : '-'}</td>
                <td className="px-1 py-1.5 text-center text-rose-700 border-r border-slate-200/60">{subKdl > 0 ? subKdl : '-'}</td>
                <td className="px-1 py-1.5 text-center text-slate-700 border-r border-slate-200/60">{subOut > 0 ? subOut : '-'}</td>
                <td className={`px-1 py-1.5 text-center font-extrabold ${
                  subWO === 0 ? 'text-slate-400' : subAvgProd >= 80 ? 'text-emerald-700' : subAvgProd >= 50 ? 'text-amber-700' : 'text-rose-700'
                }`}>
                  {subProdStr}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    );
  };

  // =========================================================================
  // KOMPONEN RENDER SKELETON ANIMASI TABEL (SESUAI LAYOUT PER-SEKTOR TERBARU)
  // =========================================================================
  const renderSkeletonTableColumn = (clusterCount = 1, label = 'PROVISIONING') => (
    <div className="overflow-x-auto custom-scrollbar">
      <div className="px-3 py-2 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2 animate-pulse">
        <div className="flex items-center gap-2">
          <div className="h-4 w-24 bg-sky-100 rounded-md">{label ? '' : ''}</div>
          <div className="h-3.5 w-20 bg-slate-200 rounded"></div>
        </div>
        <div className="h-3 w-28 bg-slate-200 rounded"></div>
      </div>
      <table className="w-full text-left border-collapse text-xs font-sans min-w-[440px]">
        <thead className="bg-slate-50/80 text-slate-400 font-semibold text-[10.5px] uppercase tracking-wider border-b border-slate-200/80">
          <tr>
            <th className="px-2.5 py-2 w-24 min-w-[82px] text-left border-r border-slate-200/70">Stasiun</th>
            <th className="px-2.5 py-2 min-w-[130px] text-left border-r border-slate-200/70">Tim Teknisi</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">WO</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Akt</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Vis</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Dis</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Pnd</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Kdl</th>
            <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Out</th>
            <th className="px-0.5 py-2.5 w-11 text-center">Prod</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {Array.from({ length: clusterCount }).map((_, stIdx) => (
            <React.Fragment key={stIdx}>
              {Array.from({ length: 2 }).map((__, tmIdx) => (
                <tr key={tmIdx} className="animate-pulse">
                  {tmIdx === 0 && (
                    <td rowSpan={2} className="px-2.5 py-2.5 border-r border-slate-100 bg-white align-top">
                      <div className="h-3.5 bg-slate-200 rounded w-20 mb-1.5"></div>
                      <div className="h-3 bg-slate-100 rounded w-16 mb-1"></div>
                      <div className="h-2.5 bg-slate-100 rounded w-24"></div>
                    </td>
                  )}
                  <td className="px-2.5 py-2 border-r border-slate-100">
                    <div className="h-3.5 bg-slate-200 rounded w-20 mb-1.5"></div>
                    <div className="h-2.5 bg-slate-100 rounded w-32"></div>
                  </td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3.5 w-4 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3.5 w-4 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center border-r border-slate-100"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                  <td className="px-1 py-2 text-center"><div className="h-4 w-10 bg-slate-100 rounded-full mx-auto"></div></td>
                </tr>
              ))}
              <tr className="bg-slate-50/80 border-y border-slate-200/80 animate-pulse">
                <td colSpan={2} className="px-2.5 py-1.5 border-r border-slate-200/60">
                  <div className="h-3 bg-slate-200 rounded w-28"></div>
                </td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-4 bg-slate-200 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-4 bg-slate-200 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center border-r border-slate-200/60"><div className="h-3 w-3 bg-slate-100 rounded mx-auto"></div></td>
                <td className="px-1 py-1.5 text-center"><div className="h-3 w-9 bg-slate-200 rounded mx-auto"></div></td>
              </tr>
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );

  const renderSkeletonSectorCard = (clustersPerCol = 1) => (
    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden snapshot-card">
      <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2 animate-pulse">
        <div className="flex items-center gap-2">
          <div className="h-4 w-28 bg-slate-200 rounded"></div>
          <div className="h-5 w-28 bg-white border border-slate-200/80 rounded-md"></div>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-3.5 w-10 bg-slate-200 rounded"></div>
          <div className="h-3.5 w-10 bg-slate-200 rounded"></div>
          <div className="h-5 w-16 bg-slate-200/80 rounded-full"></div>
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 xl:divide-x xl:divide-slate-200/80 items-stretch bg-white">
        <div className="min-w-0">{renderSkeletonTableColumn(clustersPerCol)}</div>
        <div className="min-w-0 hidden xl:block">{renderSkeletonTableColumn(clustersPerCol)}</div>
      </div>
    </div>
  );

  const renderSkeletonTableCard = (stationCount = 4) => {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden snapshot-card">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse text-xs font-sans min-w-[480px]">
            {/* THEAD */}
            <thead className="bg-slate-50 text-slate-400 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="w-9 min-w-[36px] max-w-[42px] px-1 py-2.5 text-center border-r border-slate-200/70 rounded-tl-xl"></th>
                <th className="px-2.5 py-2.5 w-28 text-left border-r border-slate-200/70">
                  Stasiun / TL
                </th>
                <th className="px-2.5 py-2.5 min-w-[125px] text-left border-r border-slate-200/70">
                  Tim Teknisi
                </th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">WO</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Akt</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Vis</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Dis</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Pnd</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Kdl</th>
                <th className="px-0.5 py-2.5 w-7 text-center border-r border-slate-200/70">Out</th>
                <th className="px-0.5 py-2.5 w-11 text-center rounded-tr-xl">Prod</th>
              </tr>
            </thead>

            {/* TBODY SKELETON SHIMMER */}
            <tbody className="divide-y divide-slate-100">
              {Array.from({ length: stationCount }).map((_, stIdx) => {
                const teamCount = stIdx % 2 === 0 ? 2 : 1;
                return (
                  <React.Fragment key={stIdx}>
                    {Array.from({ length: teamCount }).map((__, tmIdx) => (
                      <tr key={tmIdx} className="animate-pulse">
                        {stIdx === 0 && tmIdx === 0 && (
                          <td
                            rowSpan={stationCount * 3}
                            className="w-9 min-w-[36px] max-w-[42px] px-1 py-2 border-r border-slate-100 bg-slate-50/40 align-middle text-center"
                          >
                            <div className="h-28 bg-slate-200/70 rounded-lg w-4 mx-auto animate-pulse"></div>
                          </td>
                        )}

                        {tmIdx === 0 && (
                          <td
                            rowSpan={teamCount}
                            className="px-2.5 py-2.5 border-r border-slate-100 bg-white align-top"
                          >
                            {/* Stasiun Title Shimmer */}
                            <div className="h-3.5 bg-slate-200 rounded-md w-20 mb-1.5 animate-pulse"></div>
                            {/* TL Badge Shimmer */}
                            <div className="h-4 bg-indigo-50/80 border border-indigo-100/70 rounded-md w-20 mb-1.5 animate-pulse"></div>
                            {/* Badges Shimmer */}
                            <div className="flex items-center gap-1">
                              <div className="h-3.5 bg-blue-50 border border-blue-100 rounded w-12 animate-pulse"></div>
                              <div className="h-3.5 bg-slate-100 rounded w-10 animate-pulse"></div>
                            </div>
                          </td>
                        )}

                        {/* Tim Teknisi Shimmer */}
                        <td className="px-2.5 py-2 border-r border-slate-100">
                          <div className="h-3.5 bg-slate-200 rounded w-24 mb-1.5 animate-pulse"></div>
                          <div className="h-2.5 bg-slate-100 rounded w-32 animate-pulse"></div>
                        </td>

                        {/* Metric Columns Shimmer */}
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-4 w-5 bg-blue-50 rounded-md mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-emerald-50 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-indigo-50 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-rose-50 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-slate-100 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-rose-100 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center border-r border-slate-100">
                          <div className="h-3.5 w-4 bg-slate-100 rounded mx-auto animate-pulse"></div>
                        </td>
                        <td className="px-1 py-2 text-center">
                          <div className="h-4 w-10 bg-emerald-100/70 rounded-full mx-auto animate-pulse"></div>
                        </td>
                      </tr>
                    ))}

                    {/* Subtotal Shimmer */}
                    <tr className="bg-slate-50/80 border-y border-slate-200/80 animate-pulse">
                      <td colSpan={2} className="px-2.5 py-2 border-r border-slate-200/60">
                        <div className="h-3 bg-slate-200 rounded w-28 animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-5 bg-blue-100 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-4 bg-emerald-100 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-4 bg-indigo-100 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-4 bg-rose-100 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-4 bg-slate-200 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center border-r border-slate-200/60">
                        <div className="h-3.5 w-4 bg-slate-200 rounded mx-auto animate-pulse"></div>
                      </td>
                      <td className="px-1 py-2 text-center">
                        <div className="h-3.5 w-10 bg-slate-200 rounded-full mx-auto animate-pulse"></div>
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // Status loading data lengkap sampai 100% termuat
  const isDataActuallyLoading = isLoading ||
    (!pelangganData || pelangganData.length === 0) ||
    (isClustersLoading && (!stationClusters || stationClusters.length === 0));

  // Perhitungan Akurat Stasiun: Menghitung seluruh stasiun individual unik (memecah stasiun yang digabung di 1 TL seperti WDU - RBG)
  const uniqueStationsList = useMemo(() => {
    const map = new Map();

    // 1. Ambil dari master list starlite_station_counts
    stationMasterList.forEach(s => {
      const code = String(s.kode_stasiun || '').trim().toUpperCase();
      if (code) {
        map.set(code, {
          kode: code,
          nama: s.stasiun || code,
          sektor: s.sektor || ''
        });
      }
    });

    // 2. Tambahkan juga dari cluster jika ada kode custom yang dimasukkan admin
    stationClusters.forEach(sc => {
      const sList = getStationList(sc);
      sList.forEach(code => {
        const uCode = String(code).trim().toUpperCase();
        if (uCode && !map.has(uCode)) {
          const name = stationCodeToNameMap[uCode] || uCode;
          map.set(uCode, {
            kode: uCode,
            nama: name,
            sektor: ''
          });
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => a.kode.localeCompare(b.kode));
  }, [stationMasterList, stationClusters, stationCodeToNameMap]);

  // Urutkan cluster otomatis berdasarkan Sektor (Timur -> Tengah -> Barat -> lainnya) agar grup sektor selalu menyatu
  const sortedStationClusters = useMemo(() => {
    const order = { timur: 0, tengah: 1, barat: 2 };
    return [...stationClusters].sort((a, b) => {
      const sekA = (getClusterSektor(a) || 'Lainnya').trim();
      const sekB = (getClusterSektor(b) || 'Lainnya').trim();
      const rankA = order[sekA.toLowerCase()] ?? (sekA.toLowerCase() === 'lainnya' ? 999 : 500);
      const rankB = order[sekB.toLowerCase()] ?? (sekB.toLowerCase() === 'lainnya' ? 999 : 500);
      if (rankA !== rankB) return rankA - rankB;
      return sekA.localeCompare(sekB);
    });
  }, [stationClusters, stationCodeToSektorMap]);

  // Daftar sektor dinamis beserta kode stasiunnya berdasarkan konfigurasi cluster saat ini
  const availableSektorOptions = useMemo(() => {
    const sectorMap = new Map();
    sortedStationClusters.forEach(sc => {
      const sek = getClusterSektor(sc);
      if (!sek) return;
      const key = sek.toUpperCase();
      if (!sectorMap.has(key)) {
        sectorMap.set(key, { label: sek, stations: [] });
      }
      const entry = sectorMap.get(key);
      getStationList(sc).forEach(code => {
        if (code && !entry.stations.includes(code)) {
          entry.stations.push(code);
        }
      });
    });
    return Array.from(sectorMap.entries()).map(([upper, info]) => ({
      value: `SEKTOR_${upper}`,
      label: info.label,
      stations: info.stations
    }));
  }, [sortedStationClusters, stationCodeToSektorMap]);

  // Kelompokkan cluster & tim per Sektor menjadi 2 kelompok langsung: PROVISIONING (kiri) dan ASSURANCE (kanan)
  const filteredSectorGroups = useMemo(() => {
    const groupMap = new Map();

    sortedStationClusters.forEach(sc => {
      const clusterSektor = getClusterSektor(sc) || 'Lainnya';
      const clusterStationCodes = getStationList(sc);

      const matchingTeams = (sc.teams || []).filter(tm => {
        const tmStasiun = getTeamStationDisplay(sc, tm);
        const tmCodes = getTeamStationList(sc, tm);

        if (stationFilter !== 'ALL') {
          if (stationFilter.startsWith('SEKTOR_')) {
            const targetSektor = stationFilter.replace('SEKTOR_', '').toLowerCase();
            if (!clusterSektor.toLowerCase().includes(targetSektor)) return false;
          } else {
            const filterSt = stationFilter.toLowerCase();
            const sList = tmCodes.map(s => s.toLowerCase());
            const sNames = sList.map(code => (stationCodeToNameMap[code.toUpperCase()] || '').toLowerCase());
            const isMatch = tmStasiun.toLowerCase() === filterSt || String(sc.stasiun || '').toLowerCase() === filterSt || sList.includes(filterSt) || sNames.includes(filterSt);
            if (!isMatch) return false;
          }
        }

        if (deferredSearchQuery.trim()) {
          const q = deferredSearchQuery.toLowerCase();
          const resolvedTL = getTeamTL(sc, tm);
          const trackLabel = getTeamTrack(tm) === 'ASSURANCE' ? 'assurance sat' : 'provisioning';
          const matchName = (tm.nama || '').toLowerCase().includes(q);
          const matchSt = tmStasiun.toLowerCase().includes(q) || (sc.stasiun || '').toLowerCase().includes(q);
          const matchSpv = (sc.spvSite || '').toLowerCase().includes(q);
          const matchTL = resolvedTL.toLowerCase().includes(q) || (sc.tlProvisioning || '').toLowerCase().includes(q) || (sc.tlAssurance || '').toLowerCase().includes(q);
          const matchSektor = clusterSektor.toLowerCase().includes(q);
          const matchTrack = trackLabel.includes(q);
          const matchMemb = (tm.anggota || []).some(m => (m.nama || '').toLowerCase().includes(q) || (m.username || '').toLowerCase().includes(q));
          const matchIndividualSt = tmCodes.some(s => s.toLowerCase().includes(q));
          return matchName || matchSt || matchSpv || matchTL || matchMemb || matchIndividualSt || matchSektor || matchTrack;
        }
        return true;
      });

      if (matchingTeams.length === 0) return;

      if (!groupMap.has(clusterSektor)) {
        groupMap.set(clusterSektor, {
          sektor: clusterSektor,
          clusters: [],
          provRows: [],
          assurRows: [],
          stationSet: new Set(),
          tlSet: new Set(),
          spvSet: new Set(),
          spvList: []
        });
      }
      const g = groupMap.get(clusterSektor);
      g.clusters.push({ ...sc, filteredTeams: matchingTeams, resolvedSektor: clusterSektor });
      clusterStationCodes.forEach(c => { if (c) g.stationSet.add(c); });
      const spvName = String(sc.spvSite || '').trim();
      if (spvName && !g.spvSet.has(spvName.toLowerCase())) {
        g.spvSet.add(spvName.toLowerCase());
        g.spvList.push(spvName);
      }

      matchingTeams.forEach(tm => {
        const track = getTeamTrack(tm);
        const resolvedTL = getTeamTL(sc, tm);
        const resolvedStasiun = getTeamStationDisplay(sc, tm);
        getTeamStationList(sc, tm).forEach(c => { if (c) g.stationSet.add(c); });
        if (resolvedTL) g.tlSet.add(resolvedTL.toLowerCase());

        const rowObj = {
          ...tm,
          track,
          resolvedTL,
          resolvedStasiun
        };
        if (track === 'ASSURANCE') {
          g.assurRows.push(rowObj);
        } else {
          g.provRows.push(rowObj);
        }
      });
    });

    // Urutkan stabil berdasarkan nama TL agar baris dengan TL sama selalu bersebelahan untuk rowSpan
    const sortByTLStable = (arr) => {
      const tlFirstIndex = new Map();
      arr.forEach((r, idx) => {
        const k = String(r.resolvedTL || '').trim().toLowerCase();
        if (!tlFirstIndex.has(k)) tlFirstIndex.set(k, idx);
      });
      return arr
        .map((r, idx) => ({ r, idx }))
        .sort((a, b) => {
          const ka = String(a.r.resolvedTL || '').trim().toLowerCase();
          const kb = String(b.r.resolvedTL || '').trim().toLowerCase();
          const ra = tlFirstIndex.get(ka) ?? 9999;
          const rb = tlFirstIndex.get(kb) ?? 9999;
          if (ra !== rb) return ra - rb;
          return a.idx - b.idx;
        })
        .map(x => x.r);
    };

    return Array.from(groupMap.values()).map(g => {
      const provRows = sortByTLStable(g.provRows);
      const provStationOrder = new Map();
      provRows.forEach((r, idx) => {
        const stKey = String(r.resolvedStasiun || '').trim().toLowerCase();
        if (!provStationOrder.has(stKey)) provStationOrder.set(stKey, idx);
      });

      // Samakan urutan stasiun Assurance mengikuti urutan grup TL Provisioning bila dalam 1 TL Assurance, agar baris kiri & kanan sejajar stasiunnya
      const rawAssurSorted = sortByTLStable(g.assurRows);
      const assurDistinctTLCount = new Set(rawAssurSorted.map(r => String(r.resolvedTL || '').trim().toLowerCase()).filter(Boolean)).size;
      const assurRows = (assurDistinctTLCount <= 1 && provStationOrder.size > 0)
        ? rawAssurSorted
            .map((r, idx) => ({ r, idx }))
            .sort((a, b) => {
              const ka = String(a.r.resolvedStasiun || '').trim().toLowerCase();
              const kb = String(b.r.resolvedStasiun || '').trim().toLowerCase();
              const oa = provStationOrder.has(ka) ? provStationOrder.get(ka) : 9999;
              const ob = provStationOrder.has(kb) ? provStationOrder.get(kb) : 9999;
              if (oa !== ob) return oa - ob;
              return a.idx - b.idx;
            })
            .map(x => x.r)
        : rawAssurSorted;

      const allRows = [...provRows, ...assurRows];

      let wo = 0, akt = 0, vis = 0, dis = 0, pnd = 0, kdl = 0, out = 0, sel = 0;
      allRows.forEach(tm => {
        const m = teamMetricsMap[tm.id] || { totalWO: 0, aktivasi: 0, visit: 0, dismantle: 0, pending: 0, kendala: 0, outstanding: 0, selesai: 0 };
        wo += m.totalWO;
        akt += m.aktivasi;
        vis += m.visit;
        dis += m.dismantle;
        pnd += m.pending;
        kdl += (m.kendala || 0);
        out += m.outstanding;
        sel += m.selesai;
      });
      const avgProd = wo > 0 ? (sel / wo) * 100 : 0;

      const typeCounts = [];
      if (provRows.length > 0) typeCounts.push({ label: 'Provisioning', count: provRows.length });
      if (assurRows.length > 0) typeCounts.push({ label: 'Assurance', count: assurRows.length });

      return {
        ...g,
        spvSite: (g.spvList || []).join(' & '),
        provRows,
        assurRows,
        totalTeams: allRows.length,
        totalStations: g.stationSet.size || g.clusters.length,
        uniqueTLCount: g.tlSet.size || g.clusters.length,
        typeCounts,
        totals: {
          wo, akt, vis, dis, pnd, kdl, out,
          avgProd,
          prodStr: wo > 0 ? `${avgProd.toFixed(1).replace('.', ',')}%` : '-'
        }
      };
    });
  }, [sortedStationClusters, stationFilter, deferredSearchQuery, stationCodeToNameMap, stationCodeToSektorMap, teamMetricsMap]);

  // Jumlah stasiun operasional murni dan jumlah Team Leader unik (Provisioning + Assurance)
  const totalUniqueStationCount = uniqueStationsList.length;
  const totalTeamLeadersCount = useMemo(() => {
    const tlSet = new Set();
    allTeamsFlat.forEach(tm => {
      const name = String(tm.teamLeader || '').trim().toLowerCase();
      if (name && name !== '-') tlSet.add(name);
    });
    return tlSet.size || sortedStationClusters.length;
  }, [allTeamsFlat, sortedStationClusters]);

  return (
    <div className="flex flex-col min-h-full gap-3.5 select-none font-sans pb-4">



      {/* HEADER UTAMA & TOOLBAR NAVIGASI */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">

        {/* Judul & Info */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
            <Icon name="users" size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Monitoring Performansi Tim Lapangan
              </h2>
              {isDataActuallyLoading ? (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-ping"></span>
                  Memuat Data...
                </span>
              ) : (
                <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold tabular-nums rounded-full bg-slate-100 text-slate-700 border border-slate-200/80">
                  {totalUniqueStationCount} Stasiun ({totalTeamLeadersCount} TL) • {allTeamsFlat.length} Tim
                </span>
              )}
            </div>
            <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
              Rekapitulasi harian tugas &amp; produktivitas teknisi per stasiun secara real-time
            </p>
          </div>
        </div>

        {/* Action Buttons - Khusus Role Admin */}
        {isAdmin && (
          <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            {/* Tombol Pantau Tim - Khusus Role Admin */}
            <button
              onClick={() => setIsPantauTimOpen(true)}
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-[11px] sm:text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              title="Pantau Lokasi Live & Baterai Teknisi di Peta"
            >
              <Icon name="map-pin" size={13} />
              <span>Pantau Tim</span>
            </button>

            {/* Tombol Kelola Petugas - Khusus Role Admin */}
            <button
              onClick={() => setIsManagePetugasOpen(true)}
              className="relative flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 bg-slate-700 hover:bg-slate-800 active:scale-95 text-white text-[11px] sm:text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              title={pendingPetugasCount > 0 ? `Kelola Master Data Petugas (${pendingPetugasCount} registrasi baru menunggu persetujuan)` : 'Kelola Master Data Petugas & Akun IKR'}
            >
              <Icon name="user-check" size={13} />
              <span>Petugas</span>
              {pendingPetugasCount > 0 && (
                <span className="ml-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold leading-none tabular-nums shadow-2xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                  <span>{pendingPetugasCount}</span>
                </span>
              )}
            </button>

            {/* Tombol Kelola Tim - Khusus Role Admin */}
            <button
              onClick={handleOpenManageModal}
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-[11px] sm:text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              title="Kelola Team Leader & Plotting Tim"
            >
              <Icon name="users" size={13} />
              <span>Kelola Tim</span>
            </button>
          </div>
        )}

      </div>

      {/* AREA DOKUMEN SNAPSHOT LAPORAN MONITORING (UNTUK DI-SHARE KE WA) */}
      <div
        ref={snapshotRef}
        className="flex flex-col gap-3.5 bg-slate-50/70 p-2 sm:p-2.5 rounded-2xl border border-slate-200/80"
      >

        {/* CONTAINER TABEL: PER-SEKTOR MEMANJANG */}
        {isDataActuallyLoading ? (
          <div className="flex flex-col gap-3.5 snapshot-grid-container">
            {renderSkeletonSectorCard(1)}
            {renderSkeletonSectorCard(2)}
            {renderSkeletonSectorCard(1)}
          </div>
        ) : stationClusters.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center flex flex-col items-center justify-center">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
              <Icon name="users" size={28} />
            </div>
            <h3 className="font-extrabold text-slate-800 text-sm sm:text-base">Belum Ada Data Tim & Stasiun</h3>
            <p className="text-xs text-slate-500 max-w-md mt-1 mb-4">
              Data stasiun dan plotting tim masih kosong. Silakan tambahkan stasiun, tentukan Team Leader, dan atur anggota tim melalui menu Kelola Tim.
            </p>
            <button
              onClick={handleOpenManageModal}
              className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <Icon name="plus" size={14} />
              <span>Kelola & Tambah Tim</span>
            </button>
          </div>
        ) : filteredSectorGroups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 py-12 text-center text-slate-400 text-xs snapshot-card">
            <Icon name="search" size={24} className="mx-auto mb-2 text-slate-300" />
            Tidak ada data tim yang sesuai filter.
          </div>
        ) : (
          /* KONSEP B: TIAP SEKTOR = 1 BARIS MEMANJANG, CLUSTER BERJAJAR 2 KOLOM DI DALAMNYA */
          <div className="flex flex-col gap-3.5 snapshot-grid-container">
            {filteredSectorGroups.map(group => {
              const theme = getSektorCardTheme(group.sektor);
              const t = group.totals;
              const hasProv = group.provRows.length > 0;
              const hasAssur = group.assurRows.length > 0;
              const isDualTrack = hasProv && hasAssur;
              return (
                <div key={group.sektor} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden snapshot-card">
                  {/* Header Sektor + Ringkasan Total Sektor */}
                  <div className={`px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 ${theme.headerBg}`}>
                    <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                      <span className={`text-xs sm:text-[13px] font-extrabold uppercase tracking-wider ${theme.title}`}>
                        Sektor {group.sektor}
                      </span>
                      {group.spvSite && (
                        <>
                          <span className="h-3.5 w-px bg-slate-300/90 shrink-0" aria-hidden="true"></span>
                          <span
                            className="text-[11.5px] font-semibold text-slate-600 leading-none shrink-0"
                            title={`SPV Site Sektor ${group.sektor}: ${group.spvSite}`}
                          >
                            SPV: <strong className="font-bold text-slate-900">{group.spvSite}</strong>
                          </span>
                        </>
                      )}
                      <span className="hidden sm:inline text-slate-300 text-xs leading-none shrink-0" aria-hidden="true">•</span>
                      <span className="w-full sm:w-auto text-[11px] font-medium text-slate-600 tabular-nums leading-none shrink-0">
                        {group.uniqueTLCount} TL · {group.totalStations} Stasiun · {group.totalTeams} Tim
                      </span>
                    </div>

                    {/* Ringkasan Metrik Total Sektor */}
                    <div className="flex items-center gap-2 sm:gap-3 flex-wrap text-[11px] font-bold tabular-nums">
                      <span className="text-slate-600">
                        WO: <strong className="text-blue-700 font-extrabold">{t.wo}</strong>
                      </span>
                      <span className="text-slate-600">
                        AKT: <strong className="text-emerald-700 font-extrabold">{t.akt}</strong>
                      </span>
                      {t.vis > 0 && (
                        <span className="text-slate-600">
                          VIS: <strong className="text-indigo-700 font-extrabold">{t.vis}</strong>
                        </span>
                      )}
                      {t.dis > 0 && (
                        <span className="text-slate-600">
                          DIS: <strong className="text-rose-700 font-extrabold">{t.dis}</strong>
                        </span>
                      )}
                      {t.pnd > 0 && (
                        <span className="text-slate-600">
                          PND: <strong className="text-amber-700 font-extrabold">{t.pnd}</strong>
                        </span>
                      )}
                      {t.kdl > 0 && (
                        <span className="text-slate-600">
                          KDL: <strong className="text-rose-700 font-extrabold">{t.kdl}</strong>
                        </span>
                      )}
                      {t.out > 0 && (
                        <span className="text-slate-600">
                          OUT: <strong className="text-slate-800 font-extrabold">{t.out}</strong>
                        </span>
                      )}
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[10.5px] leading-none font-extrabold ${getProdBadgeClass(t.avgProd, t.wo > 0)}`}>
                        PROD {t.prodStr}
                      </span>
                    </div>
                  </div>

                  {/* Isi Sektor: Kiri = Provisioning, Kanan = Assurance (urutan stasiun diselaraskan baris per baris) */}
                  {(() => {
                    const provOrderMap = new Map();
                    group.provRows.forEach((r, idx) => {
                      const k = String(r.resolvedStasiun || '').trim().toLowerCase();
                      if (!provOrderMap.has(k)) provOrderMap.set(k, idx);
                    });
                    const assurTLSet = new Set(group.assurRows.map(r => String(r.resolvedTL || '').trim().toLowerCase()).filter(Boolean));
                    const alignedAssurRows = (assurTLSet.size <= 1 && provOrderMap.size > 0)
                      ? [...group.assurRows]
                          .map((r, idx) => ({ r, idx }))
                          .sort((a, b) => {
                            const ka = String(a.r.resolvedStasiun || '').trim().toLowerCase();
                            const kb = String(b.r.resolvedStasiun || '').trim().toLowerCase();
                            const oa = provOrderMap.has(ka) ? provOrderMap.get(ka) : 9999;
                            const ob = provOrderMap.has(kb) ? provOrderMap.get(kb) : 9999;
                            if (oa !== ob) return oa - ob;
                            return a.idx - b.idx;
                          })
                          .map(x => x.r)
                      : group.assurRows;

                    return (
                      <div className={`grid grid-cols-1 ${isDualTrack ? 'xl:grid-cols-2 xl:divide-x xl:divide-slate-200/80' : ''} items-stretch bg-white snapshot-sector-split`}>
                        {hasProv && renderTrackTable(group.provRows, 'PROVISIONING', group.sektor)}
                        {hasAssur && renderTrackTable(alignedAssurRows, 'ASSURANCE', group.sektor)}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}

        {/* GRAND TOTAL BAR DI BAWAH (REKAPITULASI RESMI SEMUA STASIUN) */}
        {isDataActuallyLoading ? (
          <div className="bg-white rounded-2xl p-3 sm:px-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3 shrink-0 animate-pulse">
            <div>
              <div className="h-3.5 bg-slate-200 rounded w-48 mb-1 animate-pulse"></div>
              <div className="h-2.5 bg-slate-100 rounded w-64 animate-pulse"></div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <div className="h-6 w-20 bg-blue-50/90 rounded-lg border border-blue-100 animate-pulse"></div>
              <div className="h-6 w-16 bg-emerald-50/90 rounded border border-emerald-100 animate-pulse"></div>
              <div className="h-6 w-16 bg-indigo-50/90 rounded border border-indigo-100 animate-pulse"></div>
              <div className="h-6 w-16 bg-rose-50/90 rounded border border-rose-100 animate-pulse"></div>
              <div className="h-6 w-16 bg-amber-50/90 rounded border border-amber-100 animate-pulse"></div>
              <div className="h-6 w-16 bg-slate-100 rounded border border-slate-200 animate-pulse"></div>
              <div className="h-7 w-24 bg-emerald-100/80 rounded-full border border-emerald-200 animate-pulse"></div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl p-3 sm:px-5 border border-slate-200/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
            <div>
              <div className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                Total Keseluruhan ({totalUniqueStationCount} Stasiun • {totalTeamLeadersCount} Team Leader)
              </div>
              <div className="text-[11px] text-slate-500">
                Rekapitulasi performansi {allTeamsFlat.length} tim operasional di {totalUniqueStationCount} stasiun hari ini
              </div>
            </div>

            {/* Mobile Grid 4x2 (< sm) */}
            <div className="sm:hidden grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 text-center tabular-nums">
              <div className="bg-blue-50/70 border border-blue-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-blue-600 uppercase">Total WO</div>
                <div className="text-xs font-extrabold text-blue-800 mt-0.5">{grandTotal.wo}</div>
              </div>
              <div className="bg-emerald-50/70 border border-emerald-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-emerald-600 uppercase">Aktivasi</div>
                <div className="text-xs font-extrabold text-emerald-800 mt-0.5">{grandTotal.akt}</div>
              </div>
              <div className="bg-indigo-50/70 border border-indigo-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-indigo-600 uppercase">Visit</div>
                <div className="text-xs font-extrabold text-indigo-800 mt-0.5">{grandTotal.vis}</div>
              </div>
              <div className="bg-rose-50/70 border border-rose-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-rose-600 uppercase">Dismantle</div>
                <div className="text-xs font-extrabold text-rose-800 mt-0.5">{grandTotal.dis}</div>
              </div>
              <div className="bg-amber-50/70 border border-amber-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-amber-700 uppercase">Pending</div>
                <div className="text-xs font-extrabold text-amber-800 mt-0.5">{grandTotal.pnd}</div>
              </div>
              <div className="bg-rose-50/70 border border-rose-200/60 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-rose-600 uppercase">Kendala</div>
                <div className="text-xs font-extrabold text-rose-800 mt-0.5">{grandTotal.kdl || 0}</div>
              </div>
              <div className="bg-slate-100/80 border border-slate-200/80 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-slate-500 uppercase">Outstand.</div>
                <div className="text-xs font-extrabold text-slate-800 mt-0.5">{grandTotal.out}</div>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg py-1.5 px-1">
                <div className="text-[9px] font-bold text-emerald-700 uppercase">Perf.</div>
                <div className="text-xs font-black text-emerald-800 mt-0.5">{grandTotal.prodStr}</div>
              </div>
            </div>

            {/* Desktop Row (>= sm) */}
            <div className="hidden sm:flex items-center gap-2.5 sm:gap-4 flex-wrap tabular-nums">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Total WO:</span>
                <span className="font-bold text-blue-700 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200/70 text-xs leading-none">{grandTotal.wo}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Aktivasi:</span>
                <span className="font-bold text-emerald-700 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 text-xs leading-none">{grandTotal.akt}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Visit:</span>
                <span className="font-bold text-indigo-700 px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/70 text-xs leading-none">{grandTotal.vis}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Dismantle:</span>
                <span className="font-bold text-rose-700 px-1.5 py-0.5 rounded-md bg-rose-50 border border-rose-200/70 text-xs leading-none">{grandTotal.dis}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Pending:</span>
                <span className="font-bold text-amber-700 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200/70 text-xs leading-none">{grandTotal.pnd}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Kendala:</span>
                <span className="font-bold text-rose-700 px-1.5 py-0.5 rounded-md bg-rose-50 border border-rose-200/70 text-xs leading-none">{grandTotal.kdl || 0}</span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="text-slate-600 font-semibold text-[11px]">Outstanding:</span>
                <span className="font-bold text-slate-700 px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs leading-none">{grandTotal.out}</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-bold ml-1">
                <span className="text-slate-600 text-[11px] font-semibold">Performansi:</span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-extrabold text-xs leading-none border border-emerald-200/80">
                  {grandTotal.prodStr}
                </span>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* MODAL RINCIAN TIKET / TUGAS HARI INI */}
      <MobileBottomSheet
        isOpen={detailModal.isOpen && !!detailModal.teamData}
        onClose={() => setDetailModal({ isOpen: false, teamData: null, activeTab: 'semua' })}
        maxWidthClass="max-w-2xl"
        desktopMaxHeightClass="sm:h-[560px] sm:max-h-[88vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10000]"
      >
        {detailModal.teamData && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">

            {/* Modal Header */}
            <div className="px-4 py-3 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">
                  <Icon name="list-checks" size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-extrabold text-slate-900 text-sm sm:text-base truncate">
                    Rincian Tugas: {detailModal.teamData.nama}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate">
                    TL: {detailModal.teamData.teamLeader || '-'}{detailModal.teamData.sektor ? ` • Sektor ${detailModal.teamData.sektor}` : ''} • Stasiun {detailModal.teamData.stasiun} • {formattedSelectedDate}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDetailModal({ isOpen: false, teamData: null, activeTab: 'semua' })}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            {/* Modal Tabs Ringkasan */}
            <div className="px-3 py-2.5 sm:p-3 bg-white border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap text-[11px] sm:text-xs shrink-0">
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'semua' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'semua' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Semua ({detailModal.teamData.totalWO || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'aktivasi' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'aktivasi' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Aktivasi ({detailModal.teamData.aktivasi || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'visit' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'visit' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Visit ({detailModal.teamData.visit || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'dismantle' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'dismantle' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Dismantle ({detailModal.teamData.dismantle || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'pending' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'pending' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Pending ({detailModal.teamData.pending || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'kendala' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'kendala' ? 'bg-rose-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Kendala ({detailModal.teamData.kendala || 0})
              </button>
              <button
                onClick={() => setDetailModal(prev => ({ ...prev, activeTab: 'outstanding' }))}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${detailModal.activeTab === 'outstanding' ? 'bg-slate-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Proses ({detailModal.teamData.outstanding || 0})
              </button>
            </div>

            {/* List Tugas */}
            <div className="p-3 sm:p-4 overflow-y-auto overscroll-contain flex-1 space-y-2.5 custom-scrollbar flex flex-col min-h-0 bg-slate-50/40">
              {(() => {
                const rec = detailModal.teamData.records || {};
                let items = [];
                if (detailModal.activeTab === 'semua') {
                  items = [
                    ...(rec.aktivasi || []),
                    ...(rec.visit || []),
                    ...(rec.dismantle || []),
                    ...(rec.pending || []),
                    ...(rec.kendala || []),
                    ...(rec.outstanding || [])
                  ];
                } else {
                  items = rec[detailModal.activeTab] || [];
                }

                if (items.length === 0) {
                  return (
                    <div className="flex-1 flex flex-col items-center justify-center py-12 text-center text-slate-400 text-xs">
                      <Icon name="inbox" size={36} className="mx-auto mb-2.5 text-slate-300" />
                      <p className="font-semibold text-slate-600">Tidak ada catatan tugas pada kategori ini</p>
                      <p className="text-[11px] text-slate-400 mt-1">Tanggal: {formattedSelectedDate}</p>
                    </div>
                  );
                }

                return items.map((it, idx) => {
                  let badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                  const tLow = (it.tipe || '').toLowerCase();
                  if (tLow.includes('kendala')) {
                    badgeStyle = 'bg-rose-50 text-rose-700 border-rose-200/80';
                  } else if (tLow.includes('pending')) {
                    badgeStyle = 'bg-amber-50 text-amber-700 border-amber-200/80';
                  } else if (tLow.includes('dismantle')) {
                    badgeStyle = 'bg-rose-50 text-rose-700 border-rose-200/80';
                  } else if (tLow.includes('visit')) {
                    badgeStyle = 'bg-indigo-50 text-indigo-700 border-indigo-200/80';
                  } else if (tLow.includes('proses') || tLow.includes('outstanding')) {
                    badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                  } else if (tLow.includes('aktivasi')) {
                    badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
                  }

                  return (
                    <div
                      key={idx}
                      className="p-3.5 bg-white rounded-xl border border-slate-200/90 transition-colors flex flex-col gap-2.5"
                    >
                      {/* Baris Atas: Nama Pelanggan, Tipe, ID Pelanggan */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center flex-wrap gap-2 min-w-0">
                          <span className="font-bold text-slate-900 text-xs sm:text-sm break-words">
                            {it.nama || it.id}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold border leading-tight ${badgeStyle}`}>
                            {it.tipe}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-[11px] px-2 py-0.5 bg-slate-50 text-slate-600 rounded-md border border-slate-200/80 shrink-0 tabular-nums">
                          {it.id || '-'}
                        </span>
                      </div>

                      {/* Baris Tengah: Metadata Key-Value Sejajar */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div className="min-w-0">
                          <span className="block text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Stasiun
                          </span>
                          <span className="font-semibold text-slate-800 break-words">
                            {it.stasiun || '-'}
                          </span>
                        </div>

                        <div className="min-w-0 sm:order-3">
                          <span className="block text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            SN ONT
                          </span>
                          {it.snOnt && it.snOnt !== '-' ? (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(it.snOnt);
                                showToast(`SN ONT "${it.snOnt}" disalin!`, 'success');
                              }}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800 hover:text-blue-700 cursor-pointer transition-colors text-left break-all"
                              title="Klik untuk salin Serial Number ONT"
                            >
                              <span>{it.snOnt}</span>
                              <Icon name="copy" size={11} className="text-slate-400 shrink-0" />
                            </button>
                          ) : (
                            <span className="font-mono text-slate-400">-</span>
                          )}
                        </div>

                        <div className="col-span-2 sm:col-span-1 sm:order-2 min-w-0">
                          <span className="block text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            ODP
                          </span>
                          <span className={`font-semibold break-all ${it.odp && it.odp !== '-' ? 'text-slate-800' : 'text-slate-400'}`}>
                            {it.odp && it.odp !== '-' ? it.odp : '-'}
                            {it.portOdp && it.portOdp !== '-' ? ` (Port ${it.portOdp})` : ''}
                          </span>
                        </div>
                      </div>

                      {/* Baris Bawah: Keterangan / Alasan Penuh Tanpa Truncate */}
                      {it.keterangan && it.keterangan !== '-' && (
                        <div className="text-[11px] text-slate-600 leading-relaxed break-words pt-2 border-t border-slate-100">
                          {it.keterangan}
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>

            {/* Modal Footer */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end shrink-0">
              <button
                onClick={() => setDetailModal({ isOpen: false, teamData: null, activeTab: 'semua' })}
                className="w-full sm:w-auto px-5 py-2.5 sm:py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 cursor-pointer transition-colors shadow-2xs"
              >
                Tutup
              </button>
            </div>

          </div>
        )}
      </MobileBottomSheet>

      {/* MODAL KELOLA PLOTTING TIM & TEAM LEADER - Khusus Role Admin */}
      <MobileBottomSheet
        isOpen={isAdmin && isManageModalOpen}
        onClose={() => setIsManageModalOpen(false)}
        maxWidthClass="max-w-4xl"
        desktopMaxHeightClass="sm:h-[680px] sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10000]"
      >
        {isAdmin && isManageModalOpen && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">

            {/* Modal Header */}
            <div className="px-4 py-3 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-sm shrink-0">
                  <Icon name="users" size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-extrabold text-slate-900 text-sm sm:text-base truncate">
                    Kelola Plotting Tim &amp; Team Leader
                  </h3>
                  <p className="hidden sm:block text-xs text-slate-500 font-medium truncate">
                    Atur wilayah sektor, SPV Site, TL Provisioning &amp; TL Assurance, stasiun, dan komposisi tim teknisi
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsManageModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer transition-colors shrink-0"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            {/* Datalist untuk Autocomplete Nama Teknisi */}
            <datalist id="registered-teknisi-options">
              {uniqueTeknisiList.map((t, idx) => (
                <option key={idx} value={t.nama}>
                  {t.username ? `${t.nama} (${t.username})` : t.nama}
                </option>
              ))}
            </datalist>

            {/* Datalist untuk Autocomplete Kode Stasiun dari Database (kolom kode_stasiun) */}
            <datalist id="available-station-options">
              {stationMasterList.map((st, idx) => (
                <option key={idx} value={st.kode_stasiun}>
                  {st.stasiun ? `${st.kode_stasiun} - ${st.stasiun}` : st.kode_stasiun}
                </option>
              ))}
            </datalist>

            {/* Modal Body: 2 Kolom (Mobile Pill Selector + Editor, Desktop Sidebar + Editor) */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">

              {/* MOBILE: SELECTOR WILAYAH TL HORIZONTAL (< md) */}
              <div className="md:hidden bg-slate-50 border-b border-slate-200 px-3 py-2.5 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider truncate">
                    Wilayah TL ({draftClusters.length}) • {draftClusters.reduce((acc, c) => acc + (getStationList(c).length || 1), 0)} Stasiun
                  </span>
                  <button
                    type="button"
                    onClick={handleAddStation}
                    className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer shrink-0"
                  >
                    <Icon name="plus" size={12} />
                    <span>Tambah</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {draftClusters.map((st, sIdx) => {
                    const isActive = sIdx === activeStationIdx;
                    return (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => setActiveStationIdx(sIdx)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200/80 hover:border-slate-300'
                        }`}
                      >
                        <span>{st.stasiun || `Stasiun ${sIdx + 1}`}</span>
                        <span className={`text-[9.5px] px-1.5 py-0 rounded-full tabular-nums ${
                          isActive ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {(st.teams || []).length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* DESKTOP SIDEBAR PILIH STASIUN (>= md) */}
              <div className="hidden md:flex w-60 bg-slate-50 border-r border-slate-200 flex-col shrink-0">
                <div className="p-3 border-b border-slate-200/80 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider truncate">
                    Wilayah TL ({draftClusters.length}) • {draftClusters.reduce((acc, c) => acc + (getStationList(c).length || 1), 0)} Stasiun
                  </span>
                  <button
                    onClick={handleAddStation}
                    className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer shrink-0"
                    title="Tambah Stasiun / Wilayah Baru"
                  >
                    <Icon name="plus" size={12} />
                    <span>Tambah</span>
                  </button>
                </div>

                <div className="p-2 overflow-y-auto flex-1 custom-scrollbar space-y-1">
                  {draftClusters.map((st, sIdx) => {
                    const isActive = sIdx === activeStationIdx;
                    const stCount = getStationList(st).length;
                    const stSektor = getClusterSektor(st);
                    return (
                      <div
                        key={sIdx}
                        onClick={() => setActiveStationIdx(sIdx)}
                        className={`w-full text-left p-2 rounded-xl transition-all cursor-pointer flex items-center justify-between gap-1.5 ${isActive
                          ? 'bg-blue-600 text-white font-bold shadow-sm'
                          : 'hover:bg-slate-200/60 text-slate-700 font-medium'
                          }`}
                      >
                        <div className="flex flex-col gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={sIdx === 0}
                            onClick={(e) => handleMoveStation(sIdx, -1, e)}
                            className={`p-0.5 rounded leading-none transition-colors ${sIdx === 0 ? 'opacity-25 cursor-not-allowed' : (isActive ? 'hover:bg-blue-500/80 text-blue-100 cursor-pointer' : 'hover:bg-slate-300/70 text-slate-400 hover:text-slate-700 cursor-pointer')}`}
                            title="Geser ke atas"
                          >
                            <Icon name="chevron-up" size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={sIdx === draftClusters.length - 1}
                            onClick={(e) => handleMoveStation(sIdx, 1, e)}
                            className={`p-0.5 rounded leading-none transition-colors ${sIdx === draftClusters.length - 1 ? 'opacity-25 cursor-not-allowed' : (isActive ? 'hover:bg-blue-500/80 text-blue-100 cursor-pointer' : 'hover:bg-slate-300/70 text-slate-400 hover:text-slate-700 cursor-pointer')}`}
                            title="Geser ke bawah"
                          >
                            <Icon name="chevron-down" size={11} />
                          </button>
                        </div>
                        <div className="truncate flex-1 min-w-0">
                          <div className="text-xs truncate flex items-center gap-1.5">
                            <span>{st.stasiun || 'Tanpa Nama'}</span>
                            {stSektor && (
                              <span className={`text-[8.5px] font-bold px-1.5 py-0.2 rounded border ${isActive ? 'bg-blue-700/80 text-white border-blue-400/50' : getSektorBadgeClass(stSektor)}`}>
                                {stSektor}
                              </span>
                            )}
                          </div>
                          <div className={`text-[10px] truncate ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>
                            {st.tlProvisioning || st.tlAssurance
                              ? `Prov: ${st.tlProvisioning || '-'} • Assur: ${st.tlAssurance || '-'}`
                              : `TL: ${st.teamLeader || '-'}`} {stCount > 1 ? `(${stCount} St)` : ''}
                          </div>
                        </div>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold shrink-0 ${isActive
                          ? 'bg-blue-700/80 text-blue-100'
                          : 'bg-slate-200 text-slate-600'
                          }`}>
                          {(st.teams || []).length} Tim
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* EDITOR DETAIL STASIUN & TIM */}
              <div className="flex-1 p-4 sm:p-5 overflow-y-auto custom-scrollbar flex flex-col gap-4 bg-white">
                {draftClusters[activeStationIdx] && (() => {
                  const currentSt = draftClusters[activeStationIdx];
                  return (
                    <>
                      {/* Box Pengaturan Stasiun & TL */}
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 flex flex-col gap-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black uppercase text-slate-500 tracking-wider">
                            Informasi Stasiun #{activeStationIdx + 1}
                          </span>
                          {draftClusters.length > 1 && (
                            <button
                              onClick={() => handleDeleteStation(activeStationIdx)}
                              className="text-xs text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                            >
                              <Icon name="trash-2" size={13} />
                              <span>Hapus Stasiun</span>
                            </button>
                          )}
                        </div>

                        {/* ROW 1: INPUT MULTI-STASIUN (FULL WIDTH) */}
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label className="block text-[11px] font-bold text-slate-600">
                              Cakupan Stasiun (Bisa Lebih Dari 1)
                            </label>
                            <span className="text-[10px] text-blue-600 font-black shrink-0">
                              {getStationList(currentSt).length} Stasiun Terpilih
                            </span>
                          </div>

                          {/* Area Box Chips Kode Stasiun */}
                          <div className="flex flex-wrap items-center gap-1.5 p-2 bg-white border border-slate-200 rounded-xl min-h-[42px] focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-400 transition-all">
                            {getStationList(currentSt).map((stCode, idx) => {
                              const fullName = stationCodeToNameMap[stCode];
                              return (
                                <span
                                  key={idx}
                                  title={fullName ? `${stCode} - Stasiun ${fullName}` : stCode}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200/80 rounded-lg text-xs font-black uppercase tracking-tight shadow-2xs group"
                                >
                                  <span>{stCode}</span>
                                  {fullName && (
                                    <span className="text-[10px] font-semibold text-blue-500 hidden sm:inline">
                                      ({fullName})
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveStationTag(idx)}
                                    className="text-blue-400 hover:text-rose-600 hover:bg-rose-50 rounded p-0.5 transition-colors cursor-pointer"
                                    title={`Hapus kode stasiun ${stCode}`}
                                  >
                                    <Icon name="x" size={12} />
                                  </button>
                                </span>
                              );
                            })}

                            {/* Input penambah kode stasiun baru */}
                            <div className="flex-1 min-w-[140px] flex items-center gap-1">
                              <input
                                type="text"
                                list="available-station-options"
                                value={stationTagInput}
                                onChange={(e) => setStationTagInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ',') {
                                    e.preventDefault();
                                    handleAddStationTag(stationTagInput);
                                  }
                                }}
                                placeholder={getStationList(currentSt).length === 0 ? "Pilih / ketik kode stasiun (e.g. WDU, RBG)..." : "+ Tambah kode..."}
                                className="w-full text-xs font-bold text-slate-800 bg-transparent border-none focus:outline-none placeholder-slate-400"
                              />
                              {stationTagInput.trim() && (
                                <button
                                  type="button"
                                  onClick={() => handleAddStationTag(stationTagInput)}
                                  className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded-md shrink-0 cursor-pointer transition-colors"
                                >
                                  + Tambah
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Petunjuk penggunaan */}
                          <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap text-[10px]">
                            <span className="text-slate-400">
                              Pilih <strong>kode stasiun</strong> lalu tekan <strong>Enter</strong>.
                            </span>
                            {getStationList(currentSt).length > 1 && (
                              <span className="text-blue-600 font-bold tracking-tight" title={currentSt.stasiun}>
                                Gabungan: <strong className="font-extrabold">{currentSt.stasiun}</strong>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* ROW 2: WILAYAH SEKTOR + SPV SITE + TL PROVISIONING + TL ASSURANCE (2x2 RAPI) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* INPUT WILAYAH SEKTOR */}
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <label className="block text-[11px] font-bold text-slate-600">
                                Wilayah Sektor
                              </label>
                              {currentSt.sektor && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStationField('sektor', '')}
                                  className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer shrink-0"
                                  title="Kembalikan ke deteksi otomatis sesuai kode stasiun"
                                >
                                  Reset
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <select
                                value={['', 'Timur', 'Tengah', 'Barat'].includes(currentSt.sektor || '') ? (currentSt.sektor || '') : '__CUSTOM__'}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '__CUSTOM__') {
                                    if (!currentSt.sektor || ['Timur', 'Tengah', 'Barat'].includes(currentSt.sektor)) {
                                      handleUpdateStationField('sektor', 'Utara');
                                    }
                                  } else {
                                    handleUpdateStationField('sektor', val);
                                  }
                                }}
                                className="flex-1 min-w-0 h-[38px] text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                              >
                                <option value="">Otomatis ({getClusterSektor({ ...currentSt, sektor: '' }) || 'Sesuai Stasiun'})</option>
                                <option value="Timur">Sektor Timur</option>
                                <option value="Tengah">Sektor Tengah</option>
                                <option value="Barat">Sektor Barat</option>
                                <option value="__CUSTOM__">Lainnya...</option>
                              </select>
                              {currentSt.sektor && !['Timur', 'Tengah', 'Barat'].includes(currentSt.sektor) && (
                                <input
                                  type="text"
                                  value={currentSt.sektor}
                                  onChange={(e) => handleUpdateStationField('sektor', e.target.value)}
                                  placeholder="Nama sektor..."
                                  className="w-24 h-[38px] text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-2 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shrink-0"
                                />
                              )}
                            </div>
                          </div>

                          {/* INPUT SPV SITE (OTOMATIS SINKRON 1 SEKTOR) */}
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-1.5 mb-1.5">
                              <label className="block text-[11px] font-bold text-amber-700">
                                SPV Site
                              </label>
                              {getClusterSektor(currentSt) && (
                                <span
                                  className="text-[10px] font-semibold text-amber-600 shrink-0"
                                  title={`Nama SPV Site otomatis berlaku untuk semua stasiun di Sektor ${getClusterSektor(currentSt)}`}
                                >
                                  Otomatis 1 Sektor
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              list="registered-teknisi-options"
                              value={currentSt.spvSite ?? ''}
                              onChange={(e) => handleUpdateStationField('spvSite', e.target.value)}
                              placeholder={`Nama SPV Site${getClusterSektor(currentSt) ? ` Sektor ${getClusterSektor(currentSt)}` : ''}...`}
                              className="w-full h-[38px] text-xs font-bold text-slate-800 bg-white border border-amber-200 rounded-xl px-3 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                            />
                          </div>

                          {/* INPUT TL PROVISIONING */}
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-1.5 mb-1.5">
                              <label className="block text-[11px] font-bold text-sky-700">
                                TL Provisioning
                              </label>
                              {getClusterSektor(currentSt) && (currentSt.tlProvisioning || '').trim() && (
                                <button
                                  type="button"
                                  onClick={() => handleApplySektorTL('tlProvisioning', currentSt.tlProvisioning)}
                                  className="text-[10px] font-semibold text-sky-600 hover:text-sky-700 cursor-pointer shrink-0"
                                  title={`Terapkan TL Provisioning ini ke seluruh stasiun di Sektor ${getClusterSektor(currentSt)}`}
                                >
                                  Samakan Sektor
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              list="registered-teknisi-options"
                              value={currentSt.tlProvisioning ?? ''}
                              onChange={(e) => handleUpdateStationField('tlProvisioning', e.target.value)}
                              placeholder={currentSt.teamLeader ? `Default: ${currentSt.teamLeader}` : 'Nama TL Provisioning...'}
                              className="w-full h-[38px] text-xs font-bold text-slate-800 bg-white border border-sky-200 rounded-xl px-3 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                            />
                          </div>

                          {/* INPUT TL ASSURANCE */}
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-1.5 mb-1.5">
                              <label className="block text-[11px] font-bold text-indigo-700">
                                TL Assurance
                              </label>
                              {getClusterSektor(currentSt) && (currentSt.tlAssurance || '').trim() && (
                                <button
                                  type="button"
                                  onClick={() => handleApplySektorTL('tlAssurance', currentSt.tlAssurance)}
                                  className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer shrink-0"
                                  title={`Terapkan TL Assurance ini ke seluruh stasiun di Sektor ${getClusterSektor(currentSt)}`}
                                >
                                  Samakan Sektor
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              list="registered-teknisi-options"
                              value={currentSt.tlAssurance ?? ''}
                              onChange={(e) => handleUpdateStationField('tlAssurance', e.target.value)}
                              placeholder={currentSt.teamLeader ? `Default: ${currentSt.teamLeader}` : 'Nama TL Assurance...'}
                              className="w-full h-[38px] text-xs font-bold text-slate-800 bg-white border border-indigo-200 rounded-xl px-3 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>
                        </div>
                        {currentSt.teamLeader && !currentSt.tlProvisioning && !currentSt.tlAssurance && (
                          <p className="text-[10px] text-slate-400 -mt-2">
                            TL bawaan saat ini: <strong>{currentSt.teamLeader}</strong> (dipakai otomatis jika kolom TL Provisioning / TL Assurance dikosongkan).
                          </p>
                        )}
                      </div>

                      {/* Header Daftar Tim */}
                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <h4 className="text-xs font-black uppercase text-slate-700 tracking-wider">
                            Plotting Tim Teknisi (Provisioning / Assurance)
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Pilih kategori tim (Provisioning atau Assurance) dan isi anggota teknisi (Teknisi 2 boleh dikosongkan bila slot kosong)
                          </p>
                        </div>
                        <button
                          onClick={handleAddTeam}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-xl border border-blue-200 cursor-pointer transition-colors"
                        >
                          <Icon name="plus" size={13} />
                          <span>Tambah Tim</span>
                        </button>
                      </div>

                      {/* Daftar Kartu Tim */}
                      <div className="space-y-3">
                        {(currentSt.teams || []).map((tm, tmIdx) => {
                          const mem1 = tm.anggota?.[0] || { nama: '', username: '' };
                          const mem2 = tm.anggota?.[1] || { nama: '', username: '' };
                          const isAssuranceTeam = getTeamTrack(tm) === 'ASSURANCE';

                          return (
                            <div
                              key={tm.id || tmIdx}
                              className="bg-slate-50/60 rounded-2xl border border-slate-200 p-3.5 flex flex-col gap-3 relative hover:border-slate-300 transition-colors"
                            >
                              {/* Header Kartu Tim */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
                                <div className="flex items-center gap-2 flex-1 flex-wrap sm:flex-nowrap min-w-0">
                                  <span className={`w-5 h-5 rounded-md text-white font-black text-[10px] flex items-center justify-center shrink-0 ${isAssuranceTeam ? 'bg-indigo-600' : 'bg-sky-600'}`}>
                                    {tmIdx + 1}
                                  </span>
                                  <div className="flex-1 min-w-[130px]">
                                    <input
                                      type="text"
                                      value={tm.nama || ''}
                                      onChange={(e) => handleUpdateTeamName(tmIdx, e.target.value)}
                                      placeholder="Nama Tim (e.g. WDU001)"
                                      className="w-full text-xs font-black uppercase tracking-tight text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500"
                                    />
                                  </div>
                                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateTeamType(tmIdx, 'Provisioning')}
                                      className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                                        !isAssuranceTeam
                                          ? 'bg-sky-600 text-white shadow-2xs'
                                          : 'text-slate-500 hover:text-slate-800'
                                      }`}
                                    >
                                      Provisioning
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateTeamType(tmIdx, 'Assurance')}
                                      className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                                        isAssuranceTeam
                                          ? 'bg-indigo-600 text-white shadow-2xs'
                                          : 'text-slate-500 hover:text-slate-800'
                                      }`}
                                    >
                                      Assurance
                                    </button>
                                  </div>
                                  <button
                                    onClick={() => handleAutoTeamName(tmIdx)}
                                    className="px-2 py-1 text-[10px] font-bold text-slate-500 hover:text-blue-600 hover:bg-white rounded border border-slate-200/80 cursor-pointer transition-colors shrink-0"
                                    title="Auto-generate nama tim dari nama anggota"
                                  >
                                    Auto
                                  </button>
                                </div>

                                {(currentSt.teams || []).length > 1 && (
                                  <button
                                    onClick={() => handleDeleteTeam(tmIdx)}
                                    className="text-slate-400 hover:text-rose-600 p-1 rounded hover:bg-rose-50 transition-colors cursor-pointer self-end sm:self-center"
                                    title="Hapus Tim Ini"
                                  >
                                    <Icon name="trash-2" size={14} />
                                  </button>
                                )}
                              </div>

                              {/* Form 2 Orang Teknisi */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

                                {/* Teknisi 1 */}
                                <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 flex flex-col gap-1.5">
                                  <span className="text-[10px] font-black uppercase text-blue-600 tracking-wider">
                                    Teknisi 1
                                  </span>
                                  <input
                                    type="text"
                                    list="registered-teknisi-options"
                                    value={mem1.nama || ''}
                                    onChange={(e) => handleUpdateMember(tmIdx, 0, 'nama', e.target.value)}
                                    placeholder="Nama Teknisi 1..."
                                    className="w-full text-xs text-slate-800 border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-400 font-medium"
                                  />
                                  <input
                                    type="text"
                                    value={mem1.username || ''}
                                    onChange={(e) => handleUpdateMember(tmIdx, 0, 'username', e.target.value)}
                                    placeholder="Username Telegram (opsional)"
                                    className="w-full text-[11px] text-slate-500 border border-slate-200/80 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-400 font-mono"
                                  />
                                </div>

                                {/* Teknisi 2 */}
                                <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 flex flex-col gap-1.5">
                                  <span className="text-[10px] font-black uppercase text-indigo-600 tracking-wider">
                                    Teknisi 2
                                  </span>
                                  <input
                                    type="text"
                                    list="registered-teknisi-options"
                                    value={mem2.nama || ''}
                                    onChange={(e) => handleUpdateMember(tmIdx, 1, 'nama', e.target.value)}
                                    placeholder="Nama Teknisi 2..."
                                    className="w-full text-xs text-slate-800 border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-400 font-medium"
                                  />
                                  <input
                                    type="text"
                                    value={mem2.username || ''}
                                    onChange={(e) => handleUpdateMember(tmIdx, 1, 'username', e.target.value)}
                                    placeholder="Username Telegram (opsional)"
                                    className="w-full text-[11px] text-slate-500 border border-slate-200/80 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-400 font-mono"
                                  />
                                </div>

                              </div>

                            </div>
                          );
                        })}
                      </div>

                    </>
                  );
                })()}
              </div>

            </div>

            {/* Modal Footer */}
            <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                onClick={() => setIsManageModalOpen(false)}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Batal
              </button>
              <button
                onClick={handleSaveClusters}
                disabled={isSavingClusters}
                className="px-5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer transition-colors flex items-center gap-1.5"
              >
                {isSavingClusters ? (
                  <>
                    <Icon name="refresh-cw" size={14} className="animate-spin" />
                    <span>Menyimpan ke Cloud...</span>
                  </>
                ) : (
                  <>
                    <Icon name="check" size={14} />
                    <span>Simpan Perubahan</span>
                  </>
                )}
              </button>
            </div>

          </div>
        )}
      </MobileBottomSheet>

      {/* TOAST NOTIFIKASI SELALU DI LAPISAN PALING ATAS (DI DEPAN MODAL & EFEK BLUR) */}
      {toast.show && ReactDOM.createPortal(
        <div className="fixed top-5 right-5 z-[10001] flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-2xl text-xs font-bold bg-slate-900 text-white border border-slate-700 animate-in fade-in slide-in-from-top-3">
          <Icon name={toast.type === 'success' ? 'check-circle' : toast.type === 'error' ? 'alert-circle' : 'info'} size={16} className={toast.type === 'success' ? 'text-emerald-400' : toast.type === 'error' ? 'text-rose-400' : 'text-blue-400'} />
          <span>{toast.message}</span>
        </div>,
        document.body
      )}

      {/* MODAL KONFIRMASI KUSTOM (PENGGANTI WINDOW.CONFIRM / ALERT) */}
      <MobileBottomSheet
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
        maxWidthClass="max-w-md"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10010]"
      >
        {confirmModal.isOpen && (
          <div className="p-5 flex flex-col gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100 shadow-2xs">
                <Icon name="alert-triangle" size={20} />
              </div>
              <div className="flex-1">
                <h4 className="font-extrabold text-slate-900 text-sm sm:text-base">
                  {confirmModal.title}
                </h4>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  {confirmModal.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                {confirmModal.cancelText || 'Batal'}
              </button>
              <button
                onClick={() => {
                  if (confirmModal.onConfirm) confirmModal.onConfirm();
                  setConfirmModal(prev => ({ ...prev, isOpen: false }));
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Icon name="trash-2" size={13} />
                <span>{confirmModal.confirmText || 'Ya, Hapus'}</span>
              </button>
            </div>
          </div>
        )}
      </MobileBottomSheet>

      {/* MODAL PANTAU TIM - Khusus Role Admin */}
      {isAdmin && (
        <PantauTimModal
          isOpen={isPantauTimOpen}
          onClose={() => setIsPantauTimOpen(false)}
          initialStation={stationFilter !== 'ALL' ? stationFilter : 'Semua'}
          teknisiList={teknisiList}
        />
      )}

      {/* MODAL KELOLA PETUGAS - Khusus Role Admin */}
      {isAdmin && (
        <ManagePetugasModal
          isOpen={isManagePetugasOpen}
          onClose={() => {
            setIsManagePetugasOpen(false);
            fetchPendingPetugasCount();
          }}
          onPetugasUpdated={() => {
            fetchPendingPetugasCount();
            if (typeof onRefresh === 'function') onRefresh();
          }}
          onPendingCountChange={updatePendingCount}
        />
      )}

    </div>
  );
}
