import React, { useState, useMemo, useEffect } from 'react';
import {
  Layers,
  TrendingUp,
  Users,
  Zap,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  MapPin,
  Plus,
  Search,
  ExternalLink,
  Edit3,
  Sparkles,
  ArrowUpRight,
  Radio,
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  RefreshCw
} from 'lucide-react';
import { toProperCase, buildOdpLookupMap, isPoPercepatan, isPoInnercity, isInnercityCustomer, isPercepatanCustomer } from '../utils';
import { matchCustomerToPo, cleanTahapStr } from './PoReleaseModal';
import { CustomerStatusDrilldownModal } from './CustomerStatusDrilldownModal';
import { ManagePoFormModal } from './ManagePoFormModal';
import { HomepassDetailModal } from './HomepassDetailModal';
import { TakeUpRateDetailModal } from './TakeUpRateDetailModal';
import { fetchProjectHubProjects, buildProjectHubPoMap } from '../services/projectHubService';

// KONFIGURASI SEKTOR STASIUN
const SECTOR_CONFIG = [
  {
    id: 'TIMUR',
    name: 'Sektor Timur',
    subtitle: 'Wadu, Randublatung, Sulur, Kradenan',
    colorTheme: 'from-amber-500/10 to-orange-500/5 border-amber-200 text-amber-900',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    iconColor: 'text-amber-600',
    dotColor: 'bg-amber-500',
    stations: ['wadu', 'randublatung', 'sulur', 'kradenan']
  },
  {
    id: 'TENGAH',
    name: 'Sektor Tengah',
    subtitle: 'Demak, Brumbung, Alastua, Semarang Tawang',
    colorTheme: 'from-emerald-500/10 to-teal-500/5 border-emerald-200 text-emerald-900',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    iconColor: 'text-emerald-600',
    dotColor: 'bg-emerald-500',
    stations: ['demak', 'brumbung', 'alastua', 'semarang tawang', 'tawang']
  },
  {
    id: 'BARAT',
    name: 'Sektor Barat',
    subtitle: 'Kaliwungu, Kalibodri, Weleri, Krengseng',
    colorTheme: 'from-blue-500/10 to-indigo-500/5 border-blue-200 text-blue-900',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-300',
    iconColor: 'text-blue-600',
    dotColor: 'bg-blue-500',
    stations: ['kaliwungu', 'kalibodri', 'weleri', 'krengseng']
  }
];

export const ExecutiveRolloutTracker = ({
  dynamicStationData = [],
  totals = {},
  detailPoData = [],
  pelangganData = [],
  odpData = [],
  onRefresh,
  onOpenStationModal,
  formattedDate = ''
}) => {
  // --- STATE ---
  const [expandedStations, setExpandedStations] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [healthFilter, setHealthFilter] = useState('ALL'); // 'ALL' | 'HIGH' | 'MODERATE' | 'LOW'
  const [sectorViewMode, setSectorViewMode] = useState('OFF'); // 'OFF' | 'GROUPED'
  const [selectedSectorFilter, setSelectedSectorFilter] = useState('ALL'); // 'ALL' | 'TIMUR' | 'TENGAH' | 'BARAT'

  // Drill-down Modal State
  const [drilldownStatus, setDrilldownStatus] = useState(null);
  const [drilldownStationName, setDrilldownStationName] = useState('');
  const [drilldownCustomers, setDrilldownCustomers] = useState([]);

  // Manage PO Modal State
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [manageStation, setManageStation] = useState('');
  const [poToEdit, setPoToEdit] = useState(null);

  // Homepass & RFS Detail Modal State
  const [isHomepassModalOpen, setIsHomepassModalOpen] = useState(false);

  // Take-Up Rate & Potensi HC Detail Modal State
  const [isTakeUpModalOpen, setIsTakeUpModalOpen] = useState(false);

  // ProjectHub HP Aktual Integration State
  const [phProjects, setPhProjects] = useState([]);
  const [isPhLoading, setIsPhLoading] = useState(false);
  const [phError, setPhError] = useState('');

  const loadProjectHubHpAktual = async (forceRefresh = false) => {
    setIsPhLoading(true);
    setPhError('');
    try {
      const res = await fetchProjectHubProjects(forceRefresh);
      if (res?.success) {
        setPhProjects(res.projects || []);
      }
    } catch (err) {
      setPhError(err?.message || 'Gagal memuat ProjectHub');
    } finally {
      setIsPhLoading(false);
    }
  };

  useEffect(() => {
    loadProjectHubHpAktual(false);
  }, []);

  const projectHubMap = useMemo(() => {
    return buildProjectHubPoMap(detailPoData, phProjects);
  }, [detailPoData, phProjects]);

  // Toggle Accordion
  const toggleStation = (stName) => {
    setExpandedStations(prev => ({
      ...prev,
      [stName]: !prev[stName]
    }));
  };

  const expandAll = () => {
    const all = {};
    dynamicStationData.forEach(st => {
      all[st.stasiun] = true;
    });
    setExpandedStations(all);
  };

  const collapseAll = () => {
    setExpandedStations({});
  };

  // --- GLOBAL CUSTOMER HEALTH CALCULATIONS ---
  // --- GLOBAL CUSTOMER HEALTH CALCULATIONS & PRE-INDEXED LISTS ---
  const customerHealthLists = useMemo(() => {
    const suspendList = [];
    const readyList = [];
    const dismantledList = [];
    let aktifCount = 0;

    (pelangganData || []).forEach(p => {
      const akt = String(p.status_aktivasi || p.aktivasi || p.statusAktivasi || '').trim().toUpperCase();
      const ikr = String(p.status_ikr || p.ikr || p.statusIkr || '').trim().toUpperCase();

      if (akt === 'SUSPEND') {
        suspendList.push(p);
      } else if (akt === 'READY TO DISMANTLE' || akt.includes('READY')) {
        readyList.push(p);
      } else if (akt === 'DISMANTLED' || akt === 'DISMANTLE') {
        dismantledList.push(p);
      } else if (akt === 'AKTIF' || akt === 'SUDAH' || ikr === 'SUDAH') {
        aktifCount++;
      }
    });

    let suspendCount = suspendList.length;
    let readyCount = readyList.length;
    let dismantledCount = dismantledList.length;

    // Fallback jika pelangganData belum selesai sinkron di browser
    if (suspendCount === 0 && readyCount === 0 && (detailPoData || []).length > 0) {
      detailPoData.forEach(po => {
        suspendCount += Number(po.suspend || 0);
        readyCount += Number(po.readyToDismantle || po.readyDismantle || 0);
        dismantledCount += Number(po.dismantled || 0);
      });
    }

    return {
      totals: {
        aktif: aktifCount,
        suspend: suspendCount,
        ready: readyCount,
        dismantled: dismantledCount
      },
      suspendList,
      readyList,
      dismantledList
    };
  }, [pelangganData, detailPoData]);

  const customerHealthTotals = customerHealthLists.totals;

  // --- PRE-INDEX ODP DATA (O(1) Lookup) ---
  const odpLookupMap = useMemo(() => buildOdpLookupMap(odpData), [odpData]);

  // String kestabilan nama stasiun untuk mencegah recalculation berat saat hanya tanggal dashboard yang berubah
  const stableStationNames = useMemo(() => {
    return (dynamicStationData || []).map(r => r.stasiun).join('|');
  }, [dynamicStationData]);

  // --- PRE-COMPUTE STATION DATA (Single-pass grouping O(N) dengan O(1) Station Map) ---
  const stationDataMaps = useMemo(() => {
    const poMap = {};
    const custMap = {};

    const stationLookupMap = new Map();
    const stationList = (dynamicStationData || []).map(row => {
      const stName = row.stasiun;
      let targetSt = String(stName).toLowerCase().trim();
      if (targetSt === 'tawang') targetSt = 'semarang tawang';
      poMap[stName] = [];
      custMap[stName] = [];
      const entry = { stName, targetSt };
      stationLookupMap.set(targetSt, entry);
      return entry;
    });

    const findStationEntry = (rawName) => {
      if (!rawName) return null;
      let s = String(rawName).toLowerCase().trim();
      if (s === 'tawang') s = 'semarang tawang';
      const direct = stationLookupMap.get(s);
      if (direct) return direct;
      return stationList.find(item => item.targetSt.includes(s) || s.includes(item.targetSt)) || null;
    };

    (detailPoData || []).forEach(po => {
      const match = findStationEntry(po.stasiun);
      if (match) {
        poMap[match.stName].push(po);
      }
    });

    (pelangganData || []).forEach(c => {
      const match = findStationEntry(c.stasiun);
      if (match) {
        custMap[match.stName].push(c);
      }
    });

    return { poMap, custMap };
  }, [stableStationNames, detailPoData, pelangganData]);

  // --- PRE-COMPUTE PO CUSTOMER STATS & MATCHES (Optimized with Pre-indexed Matching) ---
  const poCustomerStatsMap = useMemo(() => {
    const statsMap = new Map();

    Object.keys(stationDataMaps.poMap).forEach(stName => {
      const pos = stationDataMaps.poMap[stName] || [];
      const custs = stationDataMaps.custMap[stName] || [];

      if (pos.length === 0) return;

      // Pre-index pelanggan stasiun ini SEKALI saja (hindari hitung ulang ODP Map & regex di perulangan PO)
      const indexedCusts = custs.map(c => {
        let cTahapRaw = c.tahapPembangunan || c.tahap_pembangunan || '';
        const rawOdpStr = String(c.odp || c.odpAktual || c.kodeOdp || c.label || '').trim();
        if (rawOdpStr && odpLookupMap) {
          const cleanRawOdp = rawOdpStr.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
          if (cleanRawOdp) {
            const matchedOdp = odpLookupMap.get(cleanRawOdp);
            if (matchedOdp && (matchedOdp.tahap_pembangunan || matchedOdp.tahapPembangunan)) {
              cTahapRaw = matchedOdp.tahap_pembangunan || matchedOdp.tahapPembangunan;
            }
          }
        }
        const cTahap = cleanTahapStr(cTahapRaw);
        const cPo = String(c.no_po_release || c.noPoRelease || c.noPo || '').trim().toUpperCase();
        const custIsInner = isInnercityCustomer(c, odpLookupMap);
        const custIsPerc = !custIsInner && isPercepatanCustomer(c, odpLookupMap);

        const akt = String(c.status_aktivasi || c.aktivasi || c.statusAktivasi || '').trim().toUpperCase();
        const ikr = String(c.status_ikr || c.ikr || c.statusIkr || '').trim().toUpperCase();

        const isAktif = akt === 'AKTIF' || akt === 'SUDAH';
        const isSuspend = akt === 'SUSPEND';
        const isReady = akt === 'READY TO DISMANTLE' || akt.includes('READY') || akt === 'DISMANTLING';
        const isDis = akt === 'DISMANTLED' || akt === 'DISMANTLE';
        const isAktivasi = isAktif || isSuspend || isReady || isDis || ikr === 'SUDAH';

        return {
          raw: c,
          cPo,
          cTahap,
          custIsInner,
          custIsPerc,
          isCHandover: cTahap.includes('handover'),
          cNum: cTahap.replace(/[^0-9]/g, ''),
          cSuffix: cTahap.replace(/[^a-z]/g, '').replace('reguler', '').replace('percepatan', '').replace('tahap', '').replace('hp', ''),
          isAktif,
          isSuspend,
          isReady,
          isDis,
          isAktivasi
        };
      });

      pos.forEach(po => {
        const poKey = po.id || po.noPoRelease || `${stName}_${po.tahapPembangunan || ''}_${po.noPoRelease || ''}`;

        const pPo = String(po.no_po_release || po.noPoRelease || '').trim().toUpperCase();
        const pTahap = cleanTahapStr(po.tahapPembangunan || po.tahap_pembangunan || po.hpByPo || po.segmen || '');
        const poIsInner = isPoInnercity(po);
        const poIsPerc = !poIsInner && isPoPercepatan(po);
        const isPHandover = pTahap.includes('handover');
        const pNum = pTahap.replace(/[^0-9]/g, '');
        const pSuffix = pTahap.replace(/[^a-z]/g, '').replace('reguler', '').replace('percepatan', '').replace('direct', '');

        const matchesPo = (c) => {
          if (c.cPo && pPo) {
            return c.cPo === pPo;
          }
          if (c.cTahap && pTahap && c.cTahap === pTahap) {
            return true;
          }
          if (poIsInner !== c.custIsInner) return false;
          if (poIsPerc !== c.custIsPerc) return false;

          if (c.cTahap && pTahap) {
            if (!poIsPerc) {
              if (c.cTahap === 'tahap1' && (pTahap.includes('512') && !pTahap.includes('512a') && !pTahap.includes('512b') && !pTahap.includes('512c') || pTahap.includes('tahap1'))) return true;
              if (c.cTahap === 'tahap2' && (pTahap.includes('512a') || pTahap.includes('tahap2'))) return true;
              if (c.cTahap === 'tahap3' && (pTahap.includes('512b') || pTahap.includes('tahap3'))) return true;
              if (c.cTahap === 'tahap4' && (pTahap.includes('512c') || pTahap.includes('tahap4'))) return true;
            }
            if (c.isCHandover && isPHandover) {
              if (pNum && c.cNum && pNum === c.cNum) return true;
              return false;
            }
            if (!c.isCHandover && !isPHandover) {
              if (pNum && c.cNum && pNum === c.cNum) {
                return pSuffix === c.cSuffix;
              }
            }
          }
          return false;
        };

        const matchedCusts = [];
        const aktifCusts = [];
        const suspendCusts = [];
        const readyCusts = [];
        const dismantledCusts = [];

        let poAkt = 0;
        let poAktif = 0;
        let poSuspend = 0;
        let poReady = 0;
        let poDismantled = 0;

        for (let i = 0; i < indexedCusts.length; i++) {
          const ic = indexedCusts[i];
          if (matchesPo(ic)) {
            matchedCusts.push(ic.raw);
            if (ic.isSuspend) {
              poSuspend++;
              suspendCusts.push(ic.raw);
            }
            if (ic.isReady) {
              poReady++;
              readyCusts.push(ic.raw);
            }
            if (ic.isDis) {
              poDismantled++;
              dismantledCusts.push(ic.raw);
            }
            if (ic.isAktivasi) {
              poAkt++;
              if (ic.isAktif) {
                poAktif++;
                aktifCusts.push(ic.raw);
              }
            }
          }
        }

        if (matchedCusts.length === 0) {
          poAkt = Number(po.totalAktivasiHc || 0);
          poAktif = Number(po.hcAktif || 0);
          poSuspend = Number(po.suspend || 0);
          poReady = Number(po.readyToDismantle || po.readyDismantle || 0);
          poDismantled = Number(po.dismantled || 0);
        }

        statsMap.set(poKey, {
          matchedCusts,
          poAkt,
          poAktif,
          poSuspend,
          poReady,
          poDismantled,
          aktifCusts,
          suspendCusts,
          readyCusts,
          dismantledCusts
        });
      });
    });

    return statsMap;
  }, [stationDataMaps, odpLookupMap]);

  // Kalkulasi Total HP RFS global
  const totalRfs = useMemo(() => {
    return (detailPoData || []).reduce((acc, po) => acc + Number(po.hp_rfs || po.hpRfs || 0), 0);
  }, [detailPoData]);

  // Top activating stations today
  const topStationsToday = useMemo(() => {
    return [...dynamicStationData]
      .filter(st => Number(st.aktifHariIniVal || 0) > 0)
      .sort((a, b) => Number(b.aktifHariIniVal || 0) - Number(a.aktifHariIniVal || 0))
      .slice(0, 3);
  }, [dynamicStationData]);

  // Handle Drilldown click
  const handleOpenDrilldown = (statusType, stationName, customerList) => {
    setDrilldownStatus(statusType);
    setDrilldownStationName(stationName);
    setDrilldownCustomers(customerList);
  };

  // Filtered stations based on search & health status
  const filteredStations = useMemo(() => {
    return dynamicStationData.filter(row => {
      const stName = String(row.stasiun || '').toLowerCase();
      const q = searchTerm.toLowerCase().trim();
      const matchSearch = !q || stName.includes(q);

      // Health Filter Calculation
      const hpReg = row.hpReguler !== undefined ? Number(row.hpReguler) : Number(row.hpTerbangun || 0);
      const hpPerc = row.hpPercepatan !== undefined ? Number(row.hpPercepatan) : Number(row.hpPercepatanVal || 0);
      const totalHp = hpReg + hpPerc;

      const aktReg = row.aktivasiReguler !== undefined ? Number(row.aktivasiReguler) : Number(row.totalAktivasiHc || 0);
      const aktPerc = row.aktivasiPercepatan !== undefined ? Number(row.aktivasiPercepatan) : Number(row.hcAktif || 0);
      const totAkt = row.totalAktivasiHc !== undefined && row.hpPercepatan !== undefined
        ? Number(row.totalAktivasiHc)
        : (aktReg + aktPerc);

      const stPos = stationDataMaps.poMap[row.stasiun] || [];
      const stRfs = stPos.reduce((acc, p) => acc + Number(p.hp_rfs || p.hpRfs || 0), 0);
      const baseHp = stRfs > 0 ? stRfs : totalHp;

      const takeUp = baseHp > 0 ? (totAkt / baseHp) * 100 : 0;

      let matchHealth = true;
      if (healthFilter === 'HIGH') matchHealth = takeUp >= 35;
      else if (healthFilter === 'MODERATE') matchHealth = takeUp >= 20 && takeUp < 35;
      else if (healthFilter === 'LOW') matchHealth = takeUp < 20;

      return matchSearch && matchHealth;
    });
  }, [dynamicStationData, searchTerm, healthFilter]);

  const isAllExpanded = useMemo(() => {
    if (filteredStations.length === 0) return false;
    return filteredStations.every(st => Boolean(expandedStations[st.stasiun]));
  }, [filteredStations, expandedStations]);

  const toggleExpandAll = () => {
    if (isAllExpanded) {
      collapseAll();
    } else {
      expandAll();
    }
  };

  const renderStationRow = (row, idx) => {
              const stName = row.stasiun;
              const isExpanded = Boolean(expandedStations[stName]);

              // Kapasitas HP
              const hpReg = row.hpReguler !== undefined ? Number(row.hpReguler) : Number(row.hpTerbangun || 0);
              const hpPerc = row.hpPercepatan !== undefined ? Number(row.hpPercepatan) : Number(row.hpPercepatanVal || 0);
              const hpInner = row.hpInnercity !== undefined ? Number(row.hpInnercity) : Number(row.hpInnercityVal || 0);
              const totalHp = hpReg + hpPerc + hpInner;

              // Aktivasi HC
              const aktReg = row.aktivasiReguler !== undefined ? Number(row.aktivasiReguler) : 0;
              const aktPerc = row.aktivasiPercepatan !== undefined ? Number(row.aktivasiPercepatan) : 0;
              const aktInner = row.aktivasiInnercity !== undefined ? Number(row.aktivasiInnercity) : 0;
              const totAkt = row.totalAktivasiHc !== undefined ? Number(row.totalAktivasiHc) : (aktReg + aktPerc + aktInner);

              // HC Aktif
              const hcAktReg = row.hcAktifReguler !== undefined ? Number(row.hcAktifReguler) : 0;
              const hcAktPerc = row.hcAktifPercepatan !== undefined ? Number(row.hcAktifPercepatan) : 0;
              const hcAktInner = row.hcAktifInnercity !== undefined ? Number(row.hcAktifInnercity) : 0;
              const totHcAktif = hcAktReg + hcAktPerc + hcAktInner;

              // Other Statuses (with segment separation)
              const stSuspend = Number(row.suspend || 0);
              const stReady = Number(row.readyToDismantle || row.readyDismantle || 0);
              const stDismantled = Number(row.dismantled || 0);

              const stSuspendReg = Number(row.suspendReguler || 0);
              const stSuspendPerc = Number(row.suspendPercepatan || 0);
              const stSuspendInner = Number(row.suspendInnercity || 0);

              const stReadyReg = Number(row.readyReguler || 0);
              const stReadyPerc = Number(row.readyPercepatan || 0);
              const stReadyInner = Number(row.readyInnercity || 0);

              const stDismantledReg = Number(row.dismantledReguler || 0);
              const stDismantledPerc = Number(row.dismantledPercepatan || 0);
              const stDismantledInner = Number(row.dismantledInnercity || 0);

              const stLainnyaReg = Math.max(0, aktReg - (hcAktReg + stSuspendReg + stReadyReg + stDismantledReg));
              const stLainnyaPerc = Math.max(0, aktPerc - (hcAktPerc + stSuspendPerc + stReadyPerc + stDismantledPerc));
              const stLainnyaInner = Math.max(0, aktInner - (hcAktInner + stSuspendInner + stReadyInner + stDismantledInner));

              // Aktivasi Hari Ini
              const aktToday = Number(row.aktifHariIniVal || 0);

              // PO List untuk stasiun ini (sudah di-cache)
              const stationPoList = stationDataMaps.poMap[stName] || [];
              const stationRfs = stationPoList.reduce((acc, po) => acc + Number(po.hp_rfs || po.hpRfs || 0), 0);

              // Pelanggan stasiun ini (sudah di-cache)
              const stationCustomers = stationDataMaps.custMap[stName] || [];

              // Kapasitas Dasar Acuan: Gunakan HP RFS (Siap Jual), fallback ke Total HP jika RFS belum ada
              const baseStationHp = stationRfs > 0 ? stationRfs : totalHp;

              // Potensi HC Siap Jual (Kapasitas Homepass RFS belum teraktivasi)
              const sisaHp = Math.max(0, baseStationHp - totAkt);
              const sisaHpPct = baseStationHp > 0 ? ((sisaHp / baseStationHp) * 100).toFixed(2) : "0.00";

              // Take-Up Rate Stasiun (Dihitung terhadap HP RFS)
              const takeUpRate = baseStationHp > 0 ? ((totAkt / baseStationHp) * 100).toFixed(2) : "0.00";
              const takeUpRateReg = hpReg > 0 ? ((aktReg / hpReg) * 100).toFixed(2) : "0.00";
              const takeUpRatePerc = hpPerc > 0 ? ((aktPerc / hpPerc) * 100).toFixed(2) : "0.00";
              const takeUpRateInner = hpInner > 0 ? ((aktInner / hpInner) * 100).toFixed(2) : "0.00";

              const activeRateReg = hpReg > 0 ? ((hcAktReg / hpReg) * 100).toFixed(2) : "0.00";
              const activeRatePerc = hpPerc > 0 ? ((hcAktPerc / hpPerc) * 100).toFixed(2) : "0.00";
              const activeRateInner = hpInner > 0 ? ((hcAktInner / hpInner) * 100).toFixed(2) : "0.00";
              const activeRateTotal = baseStationHp > 0 ? ((totHcAktif / baseStationHp) * 100).toFixed(2) : "0.00";

              const numTakeUp = Number(takeUpRate);

              // Health Status
              let healthBadge = {
                text: 'High Demand',
                color: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
                dot: 'bg-emerald-500'
              };
              if (numTakeUp < 20) {
                healthBadge = {
                  text: 'Low Take-Up',
                  color: 'bg-rose-50 text-rose-700 border-rose-200/80',
                  dot: 'bg-rose-500'
                };
              } else if (numTakeUp < 35) {
                healthBadge = {
                  text: 'Moderate Growth',
                  color: 'bg-amber-50 text-amber-700 border-amber-200/80',
                  dot: 'bg-amber-500'
                };
              }

              return (
                <div
                  key={idx}
                  className={`transition-colors ${isExpanded ? 'bg-blue-50/20' : 'hover:bg-slate-50/70'
                    }`}
                >
                  {/* --- ROW HEADER (UNIFIED ACCORDION ROW) --- */}
                  <div
                    onClick={() => toggleStation(stName)}
                    className="px-5 py-3 flex flex-col lg:grid lg:grid-cols-12 items-start gap-3 lg:gap-4 cursor-pointer select-none"
                  >
                    {/* Left: Chevron + Station Identity */}
                    <div className="flex items-start gap-3 w-full lg:col-span-3 xl:col-span-3 pt-0.5">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-all ${isExpanded ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                        <ChevronRight
                          size={15}
                          className={`transition-transform duration-200 ${isExpanded ? 'rotate-90 text-white' : 'text-slate-500'}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-slate-800 text-sm truncate">
                            {toProperCase(stName)}
                          </h3>
                          <span className="text-[10px] font-bold px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded shrink-0">
                            {stationPoList.length} PO
                          </span>
                          {aktToday > 0 && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.2 bg-emerald-50 text-emerald-700 rounded border border-emerald-200/60 shrink-0">
                              +{aktToday}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
                          Homepass: <strong className="text-slate-700">{totalHp.toLocaleString('id-ID')} HP</strong>
                          <span className="text-slate-300 mx-1">/</span>
                          <strong className={`${stationRfs > 0 ? 'text-emerald-700' : 'text-slate-400'} font-bold`}>
                            {stationRfs.toLocaleString('id-ID')} RFS
                          </strong>
                        </p>
                        <p className="text-[10px] text-slate-500 font-medium truncate">
                          Homeconnect: <strong className="text-slate-700">{totAkt.toLocaleString('id-ID')} HC</strong> ({totHcAktif.toLocaleString('id-ID')} Aktif • <span className="text-emerald-700 font-bold" title="Rasio HC Aktif terhadap Total HP RFS">{activeRateTotal}%</span>)
                        </p>
                        <p className="text-[10px] text-slate-500 font-medium truncate">
                          Potensi HC: <strong className="text-slate-700">{sisaHp.toLocaleString('id-ID')} HP</strong>
                          <span className="text-slate-400 text-[9px] ml-1">({sisaHpPct}%)</span>
                        </p>
                      </div>
                    </div>

                    {/* Center: Separated Reguler & Percepatan Progress Bars & Detail Numbers */}
                    <div className="w-full lg:col-span-6 xl:col-span-6 flex flex-col gap-1.5 justify-start">
                      {/* Track 1: HC Reguler (hanya ditampilkan jika ada kapasitas Reguler) */}
                      {hpReg > 0 && (
                        <div className="px-2.5 py-2 sm:py-1.5 rounded-lg border bg-white/90 border-slate-200/80 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 text-xs mb-1.5 sm:mb-1">
                            <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded tracking-wide uppercase shrink-0 bg-blue-50 text-blue-700 border border-blue-200/60">
                                Reguler
                              </span>
                              <span className="font-bold text-slate-700 text-[11px] sm:truncate">
                                {aktReg.toLocaleString('id-ID')} HC <span className="font-normal text-slate-400">/</span> {hpReg.toLocaleString('id-ID')} HP
                                <span className="hidden sm:inline text-slate-300 mx-1.5">•</span>
                                <span className="hidden sm:inline text-[10px] font-semibold text-emerald-700">
                                  Aktif: <strong className="font-bold">{hcAktReg.toLocaleString('id-ID')} HC </strong>
                                </span>
                              </span>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0 sm:ml-2">
                              <span
                                className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60 flex items-center gap-1"
                                title="Rasio pelanggan HC Aktif terhadap Kapasitas HP Reguler"
                              >
                                <span className="text-[9px] font-medium text-emerald-600/80 uppercase">Aktif:</span> {activeRateReg}%
                              </span>
                              <span
                                className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200/60 flex items-center gap-1"
                                title="Take-Up Rate: Total realisasi aktivasi HC terhadap Kapasitas HP Reguler"
                              >
                                <span className="text-[9px] font-medium text-blue-600/80 uppercase">Take-Up:</span> {takeUpRateReg}%
                              </span>
                            </div>
                          </div>

                          {/* Progress Bar Reguler */}
                          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden flex">
                            {hcAktReg > 0 && (
                              <div
                                className="h-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${Math.min((hcAktReg / hpReg) * 100, 100)}%` }}
                                title={`Reguler Aktif: ${hcAktReg.toLocaleString('id-ID')} HC (${activeRateReg}%)`}
                              ></div>
                            )}
                            {stSuspendReg > 0 && (
                              <div
                                className="h-full bg-amber-500 transition-all duration-500"
                                style={{ width: `${Math.min((stSuspendReg / hpReg) * 100, 100)}%` }}
                                title={`Reguler Suspend: ${stSuspendReg.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stReadyReg > 0 && (
                              <div
                                className="h-full bg-orange-500 transition-all duration-500"
                                style={{ width: `${Math.min((stReadyReg / hpReg) * 100, 100)}%` }}
                                title={`Reguler Ready Dismantle: ${stReadyReg.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stDismantledReg > 0 && (
                              <div
                                className="h-full bg-rose-500 transition-all duration-500"
                                style={{ width: `${Math.min((stDismantledReg / hpReg) * 100, 100)}%` }}
                                title={`Reguler Dismantled: ${stDismantledReg.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stLainnyaReg > 0 && (
                              <div
                                className="h-full bg-blue-500 transition-all duration-500"
                                style={{ width: `${Math.min((stLainnyaReg / hpReg) * 100, 100)}%` }}
                                title={`Reguler Lainnya: ${stLainnyaReg.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Track 2: HC Percepatan (hanya ditampilkan jika ada kapasitas Percepatan) */}
                      {hpPerc > 0 && (
                        <div className="px-2.5 py-2 sm:py-1.5 rounded-lg border bg-white/90 border-slate-200/80 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 text-xs mb-1.5 sm:mb-1">
                            <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded tracking-wide uppercase shrink-0 bg-purple-50 text-purple-700 border border-purple-200/60">
                                Percepatan
                              </span>
                              <span className="font-bold text-slate-700 text-[11px] sm:truncate">
                                {aktPerc.toLocaleString('id-ID')} HC <span className="font-normal text-slate-400">/</span> {hpPerc.toLocaleString('id-ID')} HP
                                <span className="hidden sm:inline text-slate-300 mx-1.5">•</span>
                                <span className="hidden sm:inline text-[10px] font-semibold text-emerald-700">
                                  Aktif: <strong className="font-bold">{hcAktPerc.toLocaleString('id-ID')} HC </strong>
                                </span>
                              </span>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0 sm:ml-2">
                              <span
                                className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60 flex items-center gap-1"
                                title="Rasio pelanggan HC Aktif terhadap Kapasitas HP Percepatan"
                              >
                                <span className="text-[9px] font-medium text-emerald-600/80 uppercase">Aktif:</span> {activeRatePerc}%
                              </span>
                              <span
                                className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200/60 flex items-center gap-1"
                                title="Take-Up Rate: Total realisasi aktivasi HC terhadap Kapasitas HP Percepatan"
                              >
                                <span className="text-[9px] font-medium text-purple-600/80 uppercase">Take-Up:</span> {takeUpRatePerc}%
                              </span>
                            </div>
                          </div>

                          {/* Progress Bar Percepatan */}
                          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden flex">
                            {hcAktPerc > 0 && (
                              <div
                                className="h-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${Math.min((hcAktPerc / hpPerc) * 100, 100)}%` }}
                                title={`Percepatan Aktif: ${hcAktPerc.toLocaleString('id-ID')} HC (${activeRatePerc}%)`}
                              ></div>
                            )}
                            {stSuspendPerc > 0 && (
                              <div
                                className="h-full bg-amber-500 transition-all duration-500"
                                style={{ width: `${Math.min((stSuspendPerc / hpPerc) * 100, 100)}%` }}
                                title={`Percepatan Suspend: ${stSuspendPerc.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stReadyPerc > 0 && (
                              <div
                                className="h-full bg-orange-500 transition-all duration-500"
                                style={{ width: `${Math.min((stReadyPerc / hpPerc) * 100, 100)}%` }}
                                title={`Percepatan Ready Dismantle: ${stReadyPerc.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stDismantledPerc > 0 && (
                              <div
                                className="h-full bg-rose-500 transition-all duration-500"
                                style={{ width: `${Math.min((stDismantledPerc / hpPerc) * 100, 100)}%` }}
                                title={`Percepatan Dismantled: ${stDismantledPerc.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stLainnyaPerc > 0 && (
                              <div
                                className="h-full bg-purple-500 transition-all duration-500"
                                style={{ width: `${Math.min((stLainnyaPerc / hpPerc) * 100, 100)}%` }}
                                title={`Percepatan Lainnya: ${stLainnyaPerc.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Track 3: HC Innercity (hanya ditampilkan jika ada kapasitas Innercity) */}
                      {hpInner > 0 && (
                        <div className="px-2.5 py-2 sm:py-1.5 rounded-lg border bg-white/90 border-slate-200/80 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 text-xs mb-1.5 sm:mb-1">
                            <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded tracking-wide uppercase shrink-0 bg-amber-50 text-amber-700 border border-amber-200/60">
                                Innercity
                              </span>
                              <span className="font-bold text-slate-700 text-[11px] sm:truncate">
                                {aktInner.toLocaleString('id-ID')} HC <span className="font-normal text-slate-400">/</span> {hpInner.toLocaleString('id-ID')} HP
                                <span className="hidden sm:inline text-slate-300 mx-1.5">•</span>
                                <span className="hidden sm:inline text-[10px] font-semibold text-emerald-700">
                                  Aktif: <strong className="font-bold">{hcAktInner.toLocaleString('id-ID')} HC </strong>
                                </span>
                              </span>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0 sm:ml-2">
                              <span
                                className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60 flex items-center gap-1"
                                title="Rasio pelanggan HC Aktif terhadap Kapasitas HP Innercity"
                              >
                                <span className="text-[9px] font-medium text-emerald-600/80 uppercase">Aktif:</span> {activeRateInner}%
                              </span>
                              <span
                                className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200/60 flex items-center gap-1"
                                title="Take-Up Rate: Total realisasi aktivasi HC terhadap Kapasitas HP Innercity"
                              >
                                <span className="text-[9px] font-medium text-amber-600/80 uppercase">Take-Up:</span> {takeUpRateInner}%
                              </span>
                            </div>
                          </div>

                          {/* Progress Bar Innercity */}
                          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden flex">
                            {hcAktInner > 0 && (
                              <div
                                className="h-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${Math.min((hcAktInner / hpInner) * 100, 100)}%` }}
                                title={`Innercity Aktif: ${hcAktInner.toLocaleString('id-ID')} HC (${activeRateInner}%)`}
                              ></div>
                            )}
                            {stSuspendInner > 0 && (
                              <div
                                className="h-full bg-amber-500 transition-all duration-500"
                                style={{ width: `${Math.min((stSuspendInner / hpInner) * 100, 100)}%` }}
                                title={`Innercity Suspend: ${stSuspendInner.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stReadyInner > 0 && (
                              <div
                                className="h-full bg-orange-500 transition-all duration-500"
                                style={{ width: `${Math.min((stReadyInner / hpInner) * 100, 100)}%` }}
                                title={`Innercity Ready Dismantle: ${stReadyInner.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stDismantledInner > 0 && (
                              <div
                                className="h-full bg-rose-500 transition-all duration-500"
                                style={{ width: `${Math.min((stDismantledInner / hpInner) * 100, 100)}%` }}
                                title={`Innercity Dismantled: ${stDismantledInner.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                            {stLainnyaInner > 0 && (
                              <div
                                className="h-full bg-amber-400 transition-all duration-500"
                                style={{ width: `${Math.min((stLainnyaInner / hpInner) * 100, 100)}%` }}
                                title={`Innercity Lainnya: ${stLainnyaInner.toLocaleString('id-ID')} HC`}
                              ></div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Fallback jika stasiun belum ada alokasi HP sama sekali */}
                      {hpReg === 0 && hpPerc === 0 && hpInner === 0 && (
                        <div className="px-3 py-2 rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-center">
                          <span className="text-[11px] text-slate-400 font-medium italic">Belum ada alokasi kapasitas Homepass</span>
                        </div>
                      )}
                    </div>

                    {/* Right: Health Badge & Action Buttons */}
                    <div className="flex items-center justify-between lg:justify-end gap-2 w-full lg:col-span-3 xl:col-span-3 mt-2 lg:mt-0 pt-2 lg:pt-0.5 border-t border-slate-100 lg:border-t-0">
                      <div className="flex flex-col items-start lg:items-end">
                        <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border flex items-center gap-1 whitespace-nowrap ${healthBadge.color}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${healthBadge.dot}`}></span>
                          {healthBadge.text}
                        </span>
                        <span className="text-[9px] font-bold text-slate-400 mt-0.5 ml-0.5 lg:ml-0 lg:mr-0.5" title="Take-Up Keseluruhan Stasiun">
                          Total Take-Up: <strong className="text-slate-700">{takeUpRate}%</strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Quick Button Tambah PO */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setManageStation(stName);
                            setPoToEdit(null);
                            setIsManageModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-500 hover:text-blue-600 transition-all cursor-pointer shrink-0"
                          title={`Tambah PO baru untuk stasiun ${toProperCase(stName)}`}
                        >
                          <Plus size={14} />
                        </button>

                        {/* Open Legacy Full Modal */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenStationModal) onOpenStationModal(stName);
                          }}
                          className="text-[11px] font-bold px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
                          title="Buka Modal Tabel Detail PO"
                        >
                          <span>Detail PO</span>
                          <ExternalLink size={11} className="text-slate-400" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* --- INLINE ACCORDION BODY (PO RELEASE CARDS) --- */}
                  {isExpanded && (
                    <div className="px-5 py-4 bg-slate-50/90 border-t border-slate-100 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Sparkles size={13} className="text-blue-600" />
                          <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                            Rincian PO Release ({stationPoList.length} PO)
                          </h4>
                          <button
                            type="button"
                            onClick={() => loadProjectHubHpAktual(true)}
                            disabled={isPhLoading}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-60"
                            title={phError ? `ProjectHub error: ${phError}` : 'Segarkan data HP Aktual ODP subcon dari ProjectHub'}
                          >
                            <RefreshCw size={10} className={isPhLoading ? 'animate-spin' : ''} />
                            <span>{isPhLoading ? 'Sync HP Aktual' : 'Sync ProjectHub'}</span>
                          </button>
                        </div>
                        <span className="text-[10px] font-medium text-slate-400">
                          Klik angka status pada kartu PO untuk melihat rincian pelanggan aktual.
                        </span>
                      </div>

                      {stationPoList.length === 0 ? (
                        <div className="bg-white rounded-xl p-6 text-center border border-dashed border-slate-200">
                          <p className="text-xs font-bold text-slate-600">Belum ada PO Release yang terdaftar untuk stasiun {toProperCase(stName)}</p>
                          <button
                            onClick={() => {
                              setManageStation(stName);
                              setPoToEdit(null);
                              setIsManageModalOpen(true);
                            }}
                            className="mt-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded-lg inline-flex items-center gap-1 transition-all shadow-sm cursor-pointer"
                          >
                            <Plus size={13} /> Tambah PO Sekarang
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                          {stationPoList.map((po, pIdx) => {
                            const isPoInner = isPoInnercity(po);
                            const isPoPerc = !isPoInner && isPoPercepatan(po);
                            const poHpReg = Number(po.hpReguler || po.hp_reguler || 0);
                            const poHpPerc = Number(po.hpPercepatan || po.hp_percepatan || 0);
                            const poHpInner = Number(po.hpInnercity || po.hp_innercity || 0);
                            const poTotalHp = isPoInner
                              ? (poHpInner || poHpReg || 0)
                              : (isPoPerc ? (poHpPerc || 0) : (poHpReg || 0));
                            const finalPoTotalHp = poTotalHp > 0 ? poTotalHp : (poHpReg + poHpPerc + poHpInner);
                            const poRfs = Number(po.hp_rfs || po.hpRfs || 0);
                            const basePoHp = poRfs > 0 ? poRfs : finalPoTotalHp;

                            const poKey = po.id || po.noPoRelease || `${stName}_${po.tahapPembangunan || ''}_${po.noPoRelease || ''}`;
                            const poStats = poCustomerStatsMap.get(poKey) || {
                              matchedCusts: [],
                              poAkt: Number(po.totalAktivasiHc || 0),
                              poAktif: Number(po.hcAktif || 0),
                              poSuspend: Number(po.suspend || 0),
                              poReady: Number(po.readyToDismantle || po.readyDismantle || 0),
                              poDismantled: Number(po.dismantled || 0),
                              aktifCusts: [],
                              suspendCusts: [],
                              readyCusts: [],
                              dismantledCusts: []
                            };

                            const { poAkt, poAktif, poSuspend, poReady, poDismantled, aktifCusts, suspendCusts, readyCusts, dismantledCusts } = poStats;

                            const poTakeUp = basePoHp > 0 ? ((poAkt / basePoHp) * 100).toFixed(2) : "0.00";
                            const numPoTakeUp = Number(poTakeUp);

                            return (
                              <div
                                key={pIdx}
                                className={`bg-white rounded-xl p-3.5 border border-slate-200 ${isPoInner
                                    ? 'hover:border-amber-300'
                                    : isPoPerc
                                      ? 'hover:border-purple-300'
                                      : 'hover:border-blue-300'
                                  } hover:shadow transition-all flex flex-col justify-between`}
                              >
                                <div>
                                  {/* Header: PO Number & Stage */}
                                  <div className="flex items-start justify-between gap-1.5 mb-2">
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1 flex-wrap mb-0.5">
                                        <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border ${isPoInner
                                            ? 'bg-amber-50 text-amber-700 border-amber-200/60'
                                            : isPoPerc
                                              ? 'bg-purple-50 text-purple-700 border-purple-200/60'
                                              : 'bg-blue-50 text-blue-700 border-blue-200/60'
                                          }`}>
                                          {po.tahapPembangunan || (isPoInner ? 'Innercity' : (isPoPerc ? 'Percepatan' : 'Reguler'))}
                                        </span>
                                        <span className="text-[9px] font-bold px-1 py-0.2 bg-slate-100 text-slate-600 rounded">
                                          {po.jenisPo || 'Direct'}
                                        </span>
                                      </div>
                                      <h5 className="font-extrabold text-xs text-slate-800 truncate" title={po.noPoRelease}>
                                        {po.noPoRelease}
                                      </h5>
                                    </div>

                                    <button
                                      onClick={() => {
                                        setManageStation(stName);
                                        setPoToEdit(po);
                                        setIsManageModalOpen(true);
                                      }}
                                      className={`p-1 rounded text-slate-400 ${isPoInner
                                          ? 'hover:text-amber-600 hover:bg-amber-50'
                                          : isPoPerc
                                            ? 'hover:text-purple-600 hover:bg-purple-50'
                                            : 'hover:text-blue-600 hover:bg-blue-50'
                                        } transition-colors cursor-pointer`}
                                      title="Edit data PO ini"
                                    >
                                      <Edit3 size={12} />
                                    </button>
                                  </div>

                                  {/* Progress & Utilization */}
                                  <div className="mb-2.5">
                                    <div className="flex items-center justify-between text-[10px] mb-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-slate-500 font-medium">
                                          Aktivasi: <strong className="text-slate-700">{poAkt} HC / {finalPoTotalHp} HP</strong>
                                        </span>
                                        {Number(po.hp_rfs || po.hpRfs || 0) > 0 && (
                                          <span className="text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
                                            {Number(po.hp_rfs || po.hpRfs || 0)} RFS
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-black text-emerald-600 text-[11px]" title="Persentase HC Aktif">
                                          {basePoHp > 0 ? ((poAktif / basePoHp) * 100).toFixed(2) : "0.00"}%
                                        </span>
                                        <span className="text-slate-300 text-[10px]">|</span>
                                        <span className={`font-black text-[11px] ${isPoInner
                                            ? 'text-amber-700'
                                            : isPoPerc
                                              ? 'text-purple-700'
                                              : 'text-blue-700'
                                          }`} title="Persentase Total Aktivasi">
                                          {poTakeUp}%
                                        </span>
                                      </div>
                                    </div>
                                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden flex">
                                      {poAktif > 0 && (
                                        <div
                                          className="h-full bg-emerald-500 transition-all duration-500"
                                          style={{ width: `${Math.min((poAktif / basePoHp) * 100, 100)}%` }}
                                          title={`Aktif: ${poAktif}`}
                                        ></div>
                                      )}
                                      {poSuspend > 0 && (
                                        <div
                                          className="h-full bg-amber-500 transition-all duration-500"
                                          style={{ width: `${Math.min((poSuspend / basePoHp) * 100, 100)}%` }}
                                          title={`Suspend: ${poSuspend}`}
                                        ></div>
                                      )}
                                      {poReady > 0 && (
                                        <div
                                          className="h-full bg-orange-500 transition-all duration-500"
                                          style={{ width: `${Math.min((poReady / basePoHp) * 100, 100)}%` }}
                                          title={`Dismantle: ${poReady}`}
                                        ></div>
                                      )}
                                      {poDismantled > 0 && (
                                        <div
                                          className="h-full bg-rose-500 transition-all duration-500"
                                          style={{ width: `${Math.min((poDismantled / basePoHp) * 100, 100)}%` }}
                                          title={`Dismantled: ${poDismantled}`}
                                        ></div>
                                      )}
                                      {Math.max(0, poAkt - (poAktif + poSuspend + poReady + poDismantled)) > 0 && (
                                        <div
                                          className={`h-full ${isPoInner
                                              ? 'bg-amber-500'
                                              : isPoPerc
                                                ? 'bg-purple-500'
                                                : 'bg-blue-500'
                                            } transition-all duration-500`}
                                          style={{ width: `${Math.min((Math.max(0, poAkt - (poAktif + poSuspend + poReady + poDismantled)) / basePoHp) * 100, 100)}%` }}
                                          title={`Lainnya: ${Math.max(0, poAkt - (poAktif + poSuspend + poReady + poDismantled))}`}
                                        ></div>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Customer Status Chips (Interactive Drilldown!) */}
                                <div className="pt-2 border-t border-slate-100">
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                      onClick={() => handleOpenDrilldown('AKTIF', `${toProperCase(stName)} • ${po.tahapPembangunan || po.noPoRelease}`, aktifCusts)}
                                      className="text-[10px] font-bold px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded border border-emerald-200/60 transition-all flex items-center justify-between cursor-pointer active:scale-95"
                                      title="Lihat pelanggan Aktif"
                                    >
                                      <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-500" /> Aktif</span>
                                      <strong>{poAktif}</strong>
                                    </button>

                                    <button
                                      onClick={() => handleOpenDrilldown('SUSPEND', `${toProperCase(stName)} • ${po.tahapPembangunan || po.noPoRelease}`, suspendCusts)}
                                      className="text-[10px] font-bold px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded border border-amber-200/60 transition-all flex items-center justify-between cursor-pointer active:scale-95"
                                      title="Lihat pelanggan Suspend"
                                    >
                                      <span className="flex items-center gap-1.5"><AlertCircle size={12} className="text-amber-500" /> Suspend</span>
                                      <strong>{poSuspend}</strong>
                                    </button>

                                    <button
                                      onClick={() => handleOpenDrilldown('READY TO DISMANTLE', `${toProperCase(stName)} • ${po.tahapPembangunan || po.noPoRelease}`, readyCusts)}
                                      className="text-[10px] font-bold px-2 py-1 bg-orange-50 hover:bg-orange-100 text-orange-800 rounded border border-orange-200/60 transition-all flex items-center justify-between cursor-pointer active:scale-95"
                                      title="Lihat pelanggan Ready to Dismantle"
                                    >
                                      <span className="flex items-center gap-1.5"><Clock size={12} className="text-orange-500" /> Ready to Dismantle</span>
                                      <strong>{poReady}</strong>
                                    </button>

                                    <button
                                      onClick={() => handleOpenDrilldown('DISMANTLED', `${toProperCase(stName)} • ${po.tahapPembangunan || po.noPoRelease}`, dismantledCusts)}
                                      className="text-[10px] font-bold px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 rounded border border-rose-200/60 transition-all flex items-center justify-between cursor-pointer active:scale-95"
                                      title="Lihat pelanggan Dismantled"
                                    >
                                      <span className="flex items-center gap-1.5"><XCircle size={12} className="text-rose-500" /> Dismantled</span>
                                      <strong>{poDismantled}</strong>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            };

  return (
    <div className="w-full flex flex-col gap-4 sm:gap-6">
      {/* ========================================================= */}
      {/* 1. EXECUTIVE KPI STRIP (STANDALONE CARDS OUTSIDE CONTAINER) */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">

        {/* Card 1: Total Homepass (Clickable Drilldown) */}
        <div
          onClick={() => setIsHomepassModalOpen(true)}
          className="bg-white rounded-xl p-4 border border-slate-200/70 hover:border-blue-300 transition-all relative overflow-hidden group cursor-pointer"
          title="Klik untuk melihat rincian sumber Total HP dan Total RFS"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 group-hover:text-blue-700 transition-colors">
              <Layers size={14} className="text-blue-600" />
              Total Homepass
            </span>
            <span className="text-[9px] font-extrabold px-2 py-0.5 bg-blue-50 text-blue-700 group-hover:bg-blue-100 rounded-full border border-blue-100/60 flex items-center gap-1 transition-colors">
              <span>Kapasitas Jaringan</span>
              <ChevronRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 mb-2">
            <span className="text-2xl font-black text-slate-800 tracking-tight">
              {(totals.hpTerbangun || 0).toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-bold text-slate-400">HP</span>
            {totalRfs > 0 && (
              <>
                <span className="text-slate-300 font-light mx-1">/</span>
                <span className="text-xl font-black text-emerald-600 tracking-tight">
                  {totalRfs.toLocaleString('id-ID')}
                </span>
                <span className="text-xs font-bold text-emerald-700/70">RFS</span>
              </>
            )}
          </div>

          {/* Dual-color Progress Bar (Reguler vs Percepatan) */}
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden flex mb-2">
            {totals.hpTerbangun > 0 && (
              <>
                <div
                  className="h-full bg-blue-600"
                  style={{ width: `${(totals.hpReguler / totals.hpTerbangun) * 100}%` }}
                  title={`Reguler: ${(totals.hpReguler || 0).toLocaleString('id-ID')} HP`}
                ></div>
                <div
                  className="h-full bg-purple-600"
                  style={{ width: `${(totals.hpPercepatan / totals.hpTerbangun) * 100}%` }}
                  title={`Percepatan: ${(totals.hpPercepatan || 0).toLocaleString('id-ID')} HP`}
                ></div>
                {(totals.hpInnercity || 0) > 0 && (
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: `${((totals.hpInnercity || 0) / totals.hpTerbangun) * 100}%` }}
                    title={`Innercity: ${(totals.hpInnercity || 0).toLocaleString('id-ID')} HP`}
                  ></div>
                )}
              </>
            )}
          </div>

          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 flex-wrap gap-1">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
              Reg: <strong>{(totals.hpReguler || 0).toLocaleString('id-ID')}</strong>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-purple-600"></span>
              Perc: <strong>{(totals.hpPercepatan || 0).toLocaleString('id-ID')}</strong>
            </span>
            {(totals.hpInnercity || 0) > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                Inner: <strong>{(totals.hpInnercity || 0).toLocaleString('id-ID')}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Card 2: Take-Up Rate */}
        <div
          onClick={() => setIsTakeUpModalOpen(true)}
          className="bg-white rounded-xl p-4 border border-slate-200/70 hover:border-emerald-300 transition-all relative overflow-hidden group cursor-pointer"
          title="Klik untuk melihat rincian Take-Up Rate & Akumulasi Potensi HC per Stasiun"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 group-hover:text-emerald-700 transition-colors">
              <TrendingUp size={14} className="text-emerald-600" />
              Take-Up Rate
            </span>
            <span className="text-[9px] font-extrabold px-2 py-0.5 bg-emerald-50 text-emerald-700 group-hover:bg-emerald-100 rounded-full border border-emerald-100/60 flex items-center gap-1 transition-colors">
              <span>Tingkat Penggunaan</span>
              <ChevronRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 mb-2">
            <span className="text-2xl font-black text-slate-800 tracking-tight">
              {totalRfs > 0 ? ((Number(totals.totalAktivasiHc || 0) / totalRfs) * 100).toFixed(2) : Number(totals.performaHc || 0).toFixed(2)}%
            </span>
            <span className="text-[10px] font-bold text-slate-400">dari target 40%</span>
          </div>

          {/* Target Progress Bar */}
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-2">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-700"
              style={{ width: `${Math.min(totalRfs > 0 ? (Number(totals.totalAktivasiHc || 0) / totalRfs) * 100 : Number(totals.performaHc || 0), 100)}%` }}
            ></div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 flex-wrap gap-1">
            <span>Reg: <strong className="text-slate-700">{totals.performaReguler || 0}%</strong></span>
            <span>Perc: <strong className="text-slate-700">{totals.performaPercepatan || 0}%</strong></span>
            {(totals.hpInnercity || 0) > 0 && (
              <span>Inner: <strong className="text-slate-700">{totals.performaInnercity || 0}%</strong></span>
            )}
          </div>
        </div>

        {/* Card 3: Status Kesehatan Pelanggan */}
        <div className="bg-white rounded-xl p-4 border border-slate-200/70 hover:shadow transition-all relative overflow-hidden group">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Users size={14} className="text-indigo-600" />
              Pelanggan Aktif
            </span>
            <span className="text-[9px] font-extrabold px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-100/60">
              Database
            </span>
          </div>

          <div className="flex items-baseline gap-2 mb-2">
            <span className="text-2xl font-black text-slate-800 tracking-tight">
              {(totals.hcAktif || customerHealthTotals.aktif || 0).toLocaleString('id-ID')}
            </span>
            <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60">
              HC Aktif
            </span>
          </div>

          {/* Interactive Status Chips */}
          <div className="flex items-center justify-between gap-1 pt-0.5 w-full">
            <button
              onClick={() => handleOpenDrilldown('SUSPEND', 'Semua Stasiun', customerHealthLists.suspendList)}
              className="flex-1 text-[9px] font-extrabold px-1 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded border border-amber-200/70 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1 whitespace-nowrap"
              title="Lihat pelanggan Suspend"
            >
              <AlertCircle size={9} className="text-amber-500" /> {customerHealthTotals.suspend} Suspend
            </button>
            <button
              onClick={() => handleOpenDrilldown('READY TO DISMANTLE', 'Semua Stasiun', customerHealthLists.readyList)}
              className="flex-1 text-[9px] font-extrabold px-1 py-1 bg-orange-50 hover:bg-orange-100 text-orange-800 rounded border border-orange-200/70 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1 whitespace-nowrap"
              title="Lihat pelanggan Ready Dismantle"
            >
              <Clock size={9} className="text-orange-500" /> {customerHealthTotals.ready} Dismantle
            </button>
            <button
              onClick={() => handleOpenDrilldown('DISMANTLED', 'Semua Stasiun', customerHealthLists.dismantledList)}
              className="flex-1 text-[9px] font-extrabold px-1 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 rounded border border-rose-200/70 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1 whitespace-nowrap"
              title="Lihat pelanggan Dismantled"
            >
              <XCircle size={9} className="text-rose-500" /> {customerHealthTotals.dismantled} Dismantled
            </button>
          </div>
        </div>

        {/* Card 4: Aktivasi Hari Ini */}
        <div className="bg-white rounded-xl p-4 border border-slate-200/70 hover:shadow transition-all relative overflow-hidden group">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Zap size={14} className="text-emerald-500" />
              Aktivasi Hari Ini
            </span>
            <span className="text-[9px] font-extrabold px-2 py-0.5 bg-emerald-100/70 text-emerald-800 rounded-full">
              {formattedDate || 'Hari Ini'}
            </span>
          </div>

          <div className="flex items-baseline gap-2 mb-2">
            <span className="text-2xl font-black text-emerald-600 tracking-tight">
              +{totals.aktifHariIni || 0}
            </span>
            <span className="text-[11px] font-bold text-slate-400">Pelanggan Baru</span>
          </div>

          <div className="text-[10px] font-medium text-slate-500 truncate pt-0.5">
            {topStationsToday.length > 0 ? (
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-slate-400">Top:</span>
                {topStationsToday.map((st, i) => (
                  <span key={i} className="font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[9px]">
                    {toProperCase(st.stasiun)} (+{st.aktifHariIniVal})
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-slate-400 italic">Belum ada aktivasi baru hari ini</span>
            )}
          </div>
        </div>

      </div>

      {/* ========================================================= */}
      {/* 2. STATION LIST CONTAINER (TOOLBAR & STATIONS LIST)       */}
      {/* ========================================================= */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">
        {/* SUB-TOOLBAR (SEARCH, HEALTH FILTERS, ACCORDION CONTROLS) */}
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 bg-slate-50/60 border-b border-slate-200/60 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-3">

          {/* Left: Search Box & Health Filter Chips */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:flex-wrap lg:flex-1 min-w-0 w-full lg:w-auto">
            <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-none">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari stasiun atau No PO..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar w-full sm:w-auto sm:flex-wrap">
              <button
                onClick={() => setHealthFilter('ALL')}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${healthFilter === 'ALL'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                Semua ({dynamicStationData.length})
              </button>
              <button
                onClick={() => setHealthFilter('HIGH')}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${healthFilter === 'HIGH'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/60'
                  }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                High Demand (≥35%)
              </button>
              <button
                onClick={() => setHealthFilter('MODERATE')}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${healthFilter === 'MODERATE'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200/60'
                  }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                Moderate (20-35%)
              </button>
              <button
                onClick={() => setHealthFilter('LOW')}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${healthFilter === 'LOW'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/60'
                  }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                Low Take-Up (&lt;20%)
              </button>
            </div>
          </div>

          {/* Right: Sector View Button + Unified Expand/Collapse Button */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
            {/* Tombol Sector View di sebelah kiri */}
            <button
              type="button"
              onClick={() => setSectorViewMode(prev => prev === 'GROUPED' ? 'OFF' : 'GROUPED')}
              className={`text-[10px] sm:text-[11px] font-extrabold px-3 py-1.5 rounded-lg transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 border shadow-2xs whitespace-nowrap ${
                sectorViewMode === 'GROUPED'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 border-slate-200/80'
              }`}
              title={sectorViewMode === 'GROUPED' ? "Matikan pengelompokan sektor (tampilkan daftar biasa)" : "Kelompokkan stasiun menjadi Sektor Timur, Tengah, dan Barat"}
            >
              <Layers size={13} className={sectorViewMode === 'GROUPED' ? 'text-white' : 'text-blue-600'} />
              <span>Sektor View</span>
              {sectorViewMode === 'GROUPED' && (
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
              )}
            </button>

            {/* Tombol Buka/Tutup Semua (1 Tombol Tunggal) */}
            <button
              type="button"
              onClick={toggleExpandAll}
              className="text-[10px] sm:text-[11px] font-extrabold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200/80 px-3 py-1.5 rounded-lg transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shadow-2xs whitespace-nowrap"
              title={isAllExpanded ? "Tutup Semua Stasiun (Collapse All)" : "Buka Semua Stasiun (Expand All)"}
            >
              {isAllExpanded ? (
                <>
                  <ChevronsUp size={13} className="text-slate-500" />
                  <span>Tutup Semua</span>
                </>
              ) : (
                <>
                  <ChevronsDown size={13} className="text-slate-500" />
                  <span>Buka Semua</span>
                </>
              )}
            </button>
          </div>

        </div>

                {/* Sub-header Filter Sektor (Hanya muncul saat Sektor View aktif) */}
        {sectorViewMode === 'GROUPED' && (
          <div className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-100/70 border-b border-slate-200/60 overflow-x-auto custom-scrollbar animate-fade">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1 shrink-0 flex items-center gap-1">
              <MapPin size={11} className="text-slate-400" />
              Filter Sektor:
            </span>
            <button
              type="button"
              onClick={() => setSelectedSectorFilter('ALL')}
              className={`px-3 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap active:scale-95 ${
                selectedSectorFilter === 'ALL'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200/60'
              }`}
            >
              Semua Sektor (3)
            </button>
            <button
              type="button"
              onClick={() => setSelectedSectorFilter('TIMUR')}
              className={`px-3 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap active:scale-95 flex items-center gap-1.5 ${
                selectedSectorFilter === 'TIMUR'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-800 border border-amber-200/70 hover:bg-amber-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
              Sektor Timur (4)
            </button>
            <button
              type="button"
              onClick={() => setSelectedSectorFilter('TENGAH')}
              className={`px-3 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap active:scale-95 flex items-center gap-1.5 ${
                selectedSectorFilter === 'TENGAH'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200/70 hover:bg-emerald-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              Sektor Tengah (4)
            </button>
            <button
              type="button"
              onClick={() => setSelectedSectorFilter('BARAT')}
              className={`px-3 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap active:scale-95 flex items-center gap-1.5 ${
                selectedSectorFilter === 'BARAT'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-blue-50 text-blue-800 border border-blue-200/70 hover:bg-blue-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
              Sektor Barat (4)
            </button>
          </div>
        )}

        {/* ========================================================= */}
        {/* 3. STATION ROWS (UNIFORM TABLE-LIKE ACCORDION LIST)       */}
        {/* ========================================================= */}
        {filteredStations.length === 0 ? (
          <div className="p-12 text-center">
            <Radio size={32} className="mx-auto text-slate-300 mb-2 animate-pulse" />
            <p className="text-xs font-bold text-slate-700">Tidak ada stasiun yang cocok dengan filter</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Coba ubah kata kunci pencarian atau filter status kesehatan.</p>
          </div>
        ) : sectorViewMode === 'OFF' ? (
          <div className="divide-y divide-slate-100">
            {filteredStations.map((row, idx) => renderStationRow(row, idx))}
          </div>
        ) : (
          <div className="p-3 sm:p-4 space-y-4 bg-slate-50/50">
            {SECTOR_CONFIG
              .filter(sec => selectedSectorFilter === 'ALL' || selectedSectorFilter === sec.id)
              .map(sector => {
                const stationsInSector = filteredStations.filter(st => {
                  const norm = String(st.stasiun || '').toLowerCase().trim();
                  return sector.stations.some(s => norm === s || norm.includes(s) || s.includes(norm));
                });

                // Urutkan stasiun sesuai urutan yang didefinisikan dalam sektor
                stationsInSector.sort((a, b) => {
                  const normA = String(a.stasiun || '').toLowerCase().trim();
                  const normB = String(b.stasiun || '').toLowerCase().trim();
                  const idxA = sector.stations.findIndex(s => normA === s || normA.includes(s));
                  const idxB = sector.stations.findIndex(s => normB === s || normB.includes(s));
                  return (idxA !== -1 ? idxA : 99) - (idxB !== -1 ? idxB : 99);
                });

                if (stationsInSector.length === 0 && searchTerm) return null;

                const sectorHp = stationsInSector.reduce((acc, st) => acc + (Number(st.hpTerbangun || 0) || (Number(st.hpReguler || 0) + Number(st.hpPercepatan || 0) + Number(st.hpInnercity || 0))), 0);
                const sectorAkt = stationsInSector.reduce((acc, st) => acc + Number(st.totalAktivasiHc !== undefined ? st.totalAktivasiHc : (Number(st.aktivasiReguler || 0) + Number(st.aktivasiPercepatan || 0) + Number(st.aktivasiInnercity || 0))), 0);
                const sectorHcAktif = stationsInSector.reduce((acc, st) => acc + (Number(st.hcAktifReguler || 0) + Number(st.hcAktifPercepatan || 0) + Number(st.hcAktifInnercity || 0)), 0);
                const sectorRfs = stationsInSector.reduce((acc, st) => {
                  const stPos = stationDataMaps.poMap[st.stasiun] || [];
                  return acc + stPos.reduce((poAcc, p) => poAcc + Number(p.hp_rfs || p.hpRfs || 0), 0);
                }, 0);
                const baseSectorHp = sectorRfs > 0 ? sectorRfs : sectorHp;
                const sectorTakeUp = baseSectorHp > 0 ? ((sectorAkt / baseSectorHp) * 100).toFixed(2) : "0.00";
                const sectorPotensi = Math.max(0, baseSectorHp - sectorAkt);
                const sectorPotensiPct = baseSectorHp > 0 ? ((sectorPotensi / baseSectorHp) * 100).toFixed(2) : "0.00";

                const isSectorExpanded = stationsInSector.length > 0 && stationsInSector.every(st => Boolean(expandedStations[st.stasiun]));

                const toggleSectorExpand = (e) => {
                  e.stopPropagation();
                  setExpandedStations(prev => {
                    const next = { ...prev };
                    stationsInSector.forEach(st => {
                      next[st.stasiun] = !isSectorExpanded;
                    });
                    return next;
                  });
                };

                return (
                  <div key={sector.id} className="rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs bg-white transition-all">
                    {/* Header Sektor */}
                    <div className={`p-3 sm:p-3.5 border-b flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-gradient-to-r ${sector.colorTheme}`}>
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-xl bg-white shadow-2xs border border-slate-200/80 flex items-center justify-center shrink-0 ${sector.iconColor}`}>
                          <MapPin size={16} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-black tracking-tight text-slate-800">
                              {sector.name}
                            </h3>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${sector.badgeColor}`}>
                              {stationsInSector.length} Stasiun
                            </span>
                            <span className="text-[11px] font-bold text-slate-600">
                              Take-Up: <strong className="text-slate-900">{sectorTakeUp}%</strong>
                            </span>
                          </div>
                          <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium mt-0.5">
                            {sector.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end md:self-auto flex-wrap">
                        <div className="hidden sm:flex items-center gap-2 text-[10px] sm:text-[11px] bg-white/90 px-2.5 py-1 rounded-lg border border-slate-200 font-medium text-slate-600 shadow-2xs flex-wrap">
                          <span>HP: <strong className="text-slate-800">{sectorHp.toLocaleString('id-ID')}</strong></span>
                          <span className="text-slate-300">•</span>
                          <span>Aktivasi: <strong className="text-blue-700">{sectorAkt.toLocaleString('id-ID')}</strong></span>
                          <span className="text-slate-300">•</span>
                          <span>Aktif: <strong className="text-emerald-700">{sectorHcAktif.toLocaleString('id-ID')}</strong></span>
                          <span className="text-slate-300">•</span>
                          <span title="Potensi Kapasitas Homepass Siap Jual yang belum teraktivasi">
                            Potensi: <strong className="text-slate-800">{sectorPotensi.toLocaleString('id-ID')} HC</strong> <span className="text-slate-400 font-normal">({sectorPotensiPct}%)</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={toggleSectorExpand}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center gap-1"
                          title={isSectorExpanded ? "Tutup semua stasiun di sektor ini" : "Buka semua stasiun di sektor ini"}
                        >
                          {isSectorExpanded ? (
                            <>
                              <ChevronsUp size={12} className="text-slate-400" />
                              <span>Tutup Sektor</span>
                            </>
                          ) : (
                            <>
                              <ChevronsDown size={12} className="text-slate-400" />
                              <span>Buka Sektor</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Daftar Stasiun dalam Sektor */}
                    <div className="divide-y divide-slate-100">
                      {stationsInSector.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400 italic">
                          Tidak ada stasiun yang cocok dengan filter di sektor ini.
                        </div>
                      ) : (
                        stationsInSector.map((row, sIdx) => renderStationRow(row, sIdx))
                      )}
                    </div>
                  </div>
                );
              })}

            {/* Sektor Lainnya (jika ada stasiun di luar 3 sektor) */}
            {(() => {
              const leftoverStations = filteredStations.filter(st => {
                const norm = String(st.stasiun || '').toLowerCase().trim();
                return !SECTOR_CONFIG.some(sec => sec.stations.some(s => norm === s || norm.includes(s) || s.includes(norm)));
              });
              if (leftoverStations.length === 0) return null;
              return (
                <div className="rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs bg-white">
                  <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">Stasiun Lainnya ({leftoverStations.length})</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {leftoverStations.map((row, lIdx) => renderStationRow(row, lIdx))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* ========================================================= */}
        {/* 4. FOOTER SUMMARY BAR                                     */}
        {/* ========================================================= */}
        <div className="bg-slate-50 px-3.5 sm:px-6 py-3.5 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-stretch sm:items-center text-[11px] sm:text-xs font-bold text-slate-700 gap-2.5 sm:gap-2">
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-4 sm:flex-wrap">
            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0 sm:rounded-none">
              <span className="text-[10px] sm:text-xs text-slate-500 sm:text-slate-700 font-semibold sm:font-bold">Total Kapasitas<span className="hidden sm:inline">: </span></span>
              <strong className="text-slate-900 font-extrabold text-xs block sm:inline mt-0.5 sm:mt-0">{(totals.hpTerbangun || 0).toLocaleString('id-ID')} HP</strong>
            </div>
            <span className="hidden sm:inline text-slate-300">•</span>
            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0 sm:rounded-none">
              <span className="text-[10px] sm:text-xs text-slate-500 sm:text-slate-700 font-semibold sm:font-bold">Total Aktivasi<span className="hidden sm:inline">: </span></span>
              <strong className="text-blue-700 font-extrabold text-xs block sm:inline mt-0.5 sm:mt-0">{(totals.totalAktivasiHc || 0).toLocaleString('id-ID')} HC</strong>
            </div>
            <span className="hidden sm:inline text-slate-300">•</span>
            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0 sm:rounded-none">
              <span className="text-[10px] sm:text-xs text-slate-500 sm:text-slate-700 font-semibold sm:font-bold">Total HC Aktif<span className="hidden sm:inline">: </span></span>
              <strong className="text-emerald-700 font-extrabold text-xs block sm:inline mt-0.5 sm:mt-0">{(totals.hcAktif || 0).toLocaleString('id-ID')} HC <span className="text-emerald-600 font-bold text-[10px] sm:text-xs">({totalRfs > 0 ? ((Number(totals.hcAktif || 0) / totalRfs) * 100).toFixed(2) : "0.00"}%)</span></strong>
            </div>
            <span className="hidden sm:inline text-slate-300">•</span>
            {(() => {
              const baseCapacity = totalRfs > 0 ? totalRfs : (totals.hpTerbangun || 0);
              const potVal = Math.max(0, baseCapacity - (totals.totalAktivasiHc || 0));
              const potPct = baseCapacity > 0 ? ((potVal / baseCapacity) * 100).toFixed(2) : "0.00";
              return (
                <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0 sm:rounded-none">
                  <span className="text-[10px] sm:text-xs text-slate-500 sm:text-slate-700 font-semibold sm:font-bold">Potensi HC<span className="hidden sm:inline">: </span></span>
                  <strong className="text-slate-800 font-extrabold text-xs block sm:inline mt-0.5 sm:mt-0">{potVal.toLocaleString('id-ID')} HP <span className="text-slate-500 font-normal text-[10px] sm:text-xs">({potPct}%)</span></strong>
                </div>
              );
            })()}
          </div>
          <div className="bg-blue-50/80 border border-blue-200/70 rounded-xl px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0 sm:rounded-none flex items-center justify-between sm:block">
            <span className="text-[11px] sm:text-xs text-blue-800 sm:text-slate-700 font-bold">Rata-rata Take-Up Rate<span className="hidden sm:inline">:</span></span>{' '}
            <strong className="text-blue-700 font-extrabold text-xs sm:text-xs">{totalRfs > 0 ? ((Number(totals.totalAktivasiHc || 0) / totalRfs) * 100).toFixed(2) : Number(totals.performaHc || 0).toFixed(2)}%</strong>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 5. MODAL DRILLDOWN & FORM EDIT/ADD PO                     */}
      {/* ========================================================= */}
      {/* Customer Status Drilldown Modal */}
      <CustomerStatusDrilldownModal
        isOpen={Boolean(drilldownStatus)}
        onClose={() => {
          setDrilldownStatus(null);
          setDrilldownCustomers([]);
        }}
        stasiun={drilldownStationName}
        statusType={drilldownStatus}
        customers={drilldownCustomers}
      />

      {/* Manage PO Form Modal */}
      <ManagePoFormModal
        isOpen={isManageModalOpen}
        onClose={() => {
          setIsManageModalOpen(false);
          setPoToEdit(null);
        }}
        initialStation={manageStation}
        poToEdit={poToEdit}
        odpData={odpData}
        projectHubMap={projectHubMap}
        onSuccess={onRefresh}
      />

      {/* Homepass & RFS Detail Modal */}
      <HomepassDetailModal
        isOpen={isHomepassModalOpen}
        onClose={() => setIsHomepassModalOpen(false)}
        dynamicStationData={dynamicStationData}
        detailPoData={detailPoData}
        totals={totals}
        totalRfs={totalRfs}
        projectHubMap={projectHubMap}
      />

      {/* Take-Up Rate & Akumulasi Potensi HC Detail Modal */}
      <TakeUpRateDetailModal
        isOpen={isTakeUpModalOpen}
        onClose={() => setIsTakeUpModalOpen(false)}
        dynamicStationData={dynamicStationData}
        stationDataMaps={stationDataMaps}
        totals={totals}
        totalRfs={totalRfs}
      />

    </div>
  );
};
