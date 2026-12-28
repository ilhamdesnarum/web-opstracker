import React, { useState, useRef, useMemo, useEffect, useDeferredValue } from 'react';
import ReactDOM from 'react-dom';
import { ResponsiveContainer, BarChart, CartesianGrid, XAxis, YAxis, Tooltip, Bar } from 'recharts';
import XLSX from 'xlsx-js-style';
import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';
import { OdpDetailModal } from './OdpDetailModal';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import { toProperCase, cleanOdpStr, isStationMatch, normalizeTahapStr, formatHumanErrorMessage, isInitialChartAnimationActive } from '../utils';
import { setCachedData } from '../utils/cacheManager';
import { getGlobalStatusStr } from '../utils/customerHelpers';

// Singleton Collator untuk natural sorting tanpa overhead alokasi ulang
const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function OkupansiView({ data, setData }) {
  const [selectedStation, setSelectedStation] = useState('');
  const [selectedOdc, setSelectedOdc] = useState(null);
  const [isStationDropdownOpen, setIsStationDropdownOpen] = useState(false);
  const [searchOdc, setSearchOdc] = useState('');
  const deferredSearchOdc = useDeferredValue(searchOdc);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [parsedExcelData, setParsedExcelData] = useState([]);
  const [inputTahap, setInputTahap] = useState('');
  const [isNewTahap, setIsNewTahap] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadDuplicateError, setUploadDuplicateError] = useState(null);
  const [isUploadSuccess, setIsUploadSuccess] = useState(false);
  const fileInputRef = useRef(null);
  const [syncToast, setSyncToast] = useState({ show: false, type: '', message: '' });
  const [conflictModalData, setConflictModalData] = useState(null);

  // State untuk Input Manual ODP (1 - 2 ODP)
  const [addOdpTab, setAddOdpTab] = useState('manual'); // 'manual' | 'excel'
  const [manualStation, setManualStation] = useState('');
  const [manualTahap, setManualTahap] = useState('');
  const [isManualNewTahap, setIsManualNewTahap] = useState(false);
  const [manualNewTahapInput, setManualNewTahapInput] = useState('');
  const [manualOdpRows, setManualOdpRows] = useState([
    { kodeOdp: '', kodeOdc: '', kapasitas: 8, latitude: '', longitude: '', isOdcCustom: false }
  ]);
  const [uploadedCount, setUploadedCount] = useState(0);

  // State baru untuk kontrol modal Detail Pelanggan ODP
  const [selectedOdpDetail, setSelectedOdpDetail] = useState(null);

  // State untuk modal Kelola ODP
  const [showManageOdpModal, setShowManageOdpModal] = useState(false);
  const [manageStationFilter, setManageStationFilter] = useState('');
  const [manageTahapFilter, setManageTahapFilter] = useState('');
  const [manageSearch, setManageSearch] = useState('');
  const deferredManageSearch = useDeferredValue(manageSearch);
  const [managePage, setManagePage] = useState(1);
  const [manageSortKey, setManageSortKey] = useState('kodeOdp'); // 'kodeOdp' | 'kodeOdc' | 'port'
  const [manageSortOrder, setManageSortOrder] = useState('asc'); // 'asc' | 'desc'

  const handleManageSort = (key) => {
    if (manageSortKey === key) {
      setManageSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setManageSortKey(key);
      setManageSortOrder(key === 'port' ? 'desc' : 'asc');
    }
    setManagePage(1);
  };
  const [editingOdp, setEditingOdp] = useState(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingOdp, setDeletingOdp] = useState(null);
  const [isDeletingOdp, setIsDeletingOdp] = useState(false);
  const [showMassDeleteModal, setShowMassDeleteModal] = useState(false);
  const [isMassDeleting, setIsMassDeleting] = useState(false);
  const [massDeleteTahap, setMassDeleteTahap] = useState('ALL');
  const [isManageSelectMode, setIsManageSelectMode] = useState(false);
  const [selectedManageOdpIds, setSelectedManageOdpIds] = useState([]);
  const [showMassUpdateTahapModal, setShowMassUpdateTahapModal] = useState(false);
  const [isMassUpdatingTahap, setIsMassUpdatingTahap] = useState(false);
  const [massUpdateNewTahap, setMassUpdateNewTahap] = useState('');
  const [isSyncingPorts, setIsSyncingPorts] = useState(false);

  // Peta dinamis jumlah pelanggan aktif per ODP (exclude pelanggan DISMANTLED agar port ODP idle)
  const { customerCountByOdp, odpWithCustomersSet } = useMemo(() => {
    const map = {};
    const odpSet = new Set();
    const list = data?.pelangganData || [];
    const len = list.length;

    for (let i = 0; i < len; i++) {
      const p = list[i];

      // Exclude pelanggan berstatus DISMANTLED agar kapasitas port menjadi idle
      const globStat = typeof getGlobalStatusStr === 'function' ? String(getGlobalStatusStr(p)).toUpperCase() : '';
      const rawAkt = String(p.aktivasi || p.statusAktivasi || '').trim().toUpperCase();
      if (globStat === 'DISMANTLED' || rawAkt === 'DISMANTLED' || rawAkt === 'DISMANTLE') {
        continue;
      }

      const k1 = p.odpAktual ? cleanOdpStr(p.odpAktual) : '';
      const k2 = p.odp ? cleanOdpStr(p.odp) : '';
      const k3 = p.kodeOdp ? cleanOdpStr(p.kodeOdp) : '';
      const k4 = p.kode_odp ? cleanOdpStr(p.kode_odp) : '';

      if (k1) {
        odpSet.add(k1);
        map[k1] = (map[k1] || 0) + 1;
      }
      if (k2 && k2 !== k1) {
        odpSet.add(k2);
        map[k2] = (map[k2] || 0) + 1;
      }
      if (k3 && k3 !== k1 && k3 !== k2) {
        odpSet.add(k3);
        map[k3] = (map[k3] || 0) + 1;
      }
      if (k4 && k4 !== k1 && k4 !== k2 && k4 !== k3) {
        odpSet.add(k4);
        map[k4] = (map[k4] || 0) + 1;
      }
    }
    return { customerCountByOdp: map, odpWithCustomersSet: odpSet };
  }, [data?.pelangganData]);

  // State untuk lipat/buka (collapse/expand) grup Tahap Pembangunan
  const [collapsedTahap, setCollapsedTahap] = useState({});

  const toggleTahap = (tahapName) => {
    setCollapsedTahap(prev => ({
      ...prev,
      [tahapName]: !prev[tahapName]
    }));
  };

  const handleUploadPayload = async (payloadToSend, skipDbCheck = false) => {
    if (!payloadToSend || payloadToSend.length === 0) return;
    setIsUploading(true);

    if (!skipDbCheck) {
      // 1. Cek Duplikasi Kode ODP di dalam file/input itu sendiri
      const payloadKodes = new Set();
      const duplicatesInFile = new Set();
      for (const o of payloadToSend) {
        const kod = cleanOdpStr(o.kode_odp || o.kodeOdp || o.label).toUpperCase();
        if (!kod) continue;
        if (payloadKodes.has(kod)) {
          duplicatesInFile.add(kod);
        }
        payloadKodes.add(kod);
      }

      if (duplicatesInFile.size > 0) {
        setUploadDuplicateError({ type: 'file', data: Array.from(duplicatesInFile) });
        setIsUploading(false);
        return;
      }

      // 2. Cek Duplikasi terhadap database (odpData)
      const existingOdpMap = new Map();
      (data.odpData || []).forEach(o => {
        const k = cleanOdpStr(o.kodeOdp || o.kode_odp || o.label).toUpperCase();
        if (k) existingOdpMap.set(k, o);
      });

      const duplicatesInDb = [];
      const newItems = [];
      for (const o of payloadToSend) {
        const k = cleanOdpStr(o.kode_odp || o.kodeOdp || o.label).toUpperCase();
        if (k && existingOdpMap.has(k)) {
          duplicatesInDb.push(k);
        } else {
          newItems.push(o);
        }
      }

      if (duplicatesInDb.length > 0) {
        setConflictModalData({
          duplicatesCount: duplicatesInDb.length,
          duplicatesList: duplicatesInDb,
          newItems: newItems,
          finalPayload: payloadToSend
        });
        setIsUploading(false);
        return;
      }
    }

    try {
      // 1. Dapatkan max ID riil dari database Supabase secara real-time
      // untuk mencegah bentrokan primary key (odp_pkey) pada data ODP baru
      let currentMaxId = 0;
      (data.odpData || []).forEach(o => {
        const num = Number(o.id);
        if (!isNaN(num) && num > currentMaxId) currentMaxId = num;
      });

      try {
        const { data: topOdp } = await supabase
          .from('odp')
          .select('id')
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (topOdp && !isNaN(Number(topOdp.id))) {
          currentMaxId = Math.max(currentMaxId, Number(topOdp.id));
        }
      } catch (errMax) {
        console.warn('Gagal membaca top id ODP dari Supabase:', errMax);
      }

      // Pastikan ada batas aman minimal 15000 jika data database belum terdeteksi penuh
      let nextId = Math.max(currentMaxId, 15000);

      // Map existing ODP di data lokal untuk menjaga existing ID agar update tidak membuat baris ganda
      const existingOdpMap = new Map();
      (data.odpData || []).forEach(o => {
        const key = String(o.kodeOdp || o.kode_odp || o.label || '').trim().toLowerCase();
        if (key && o.id) existingOdpMap.set(key, o.id);
      });

      const records = payloadToSend.map(o => {
        const key = String(o.kode_odp || o.kodeOdp || o.label || '').trim().toLowerCase();
        const existingId = o.id || existingOdpMap.get(key);
        // Jika ODP sudah ada di database, gunakan ID aslinya. Jika ODP baru, berikan ID baru di atas ID maksimal database
        const recordId = existingId ? Number(existingId) : ++nextId;

        return {
          id: recordId,
          label: o.label || o.kode_odp,
          kode_odp: o.kode_odp || o.label,
          kode_odc: o.kode_odc,
          kapasitas: Number(o.kapasitas) || 8,
          port_terpakai: Number(o.port_terpakai) || 0,
          latitude: String(o.latitude),
          longitude: String(o.longitude),
          stasiun: o.stasiun,
          tahap_pembangunan: o.tahap_pembangunan
        };
      });

      const BATCH_SIZE = 100;
      const savedDbRows = [];
      for (let i = 0; i < records.length; i += BATCH_SIZE) {
        const batch = records.slice(i, i + BATCH_SIZE);
        const { data: upsertedRows, error } = await supabase
          .from('odp')
          .upsert(batch, { onConflict: 'kode_odp' })
          .select();
        if (error) throw error;
        if (Array.isArray(upsertedRows) && upsertedRows.length > 0) {
          savedDbRows.push(...upsertedRows);
        } else {
          savedDbRows.push(...batch);
        }
      }

      // Perbarui state lokal & cache secara langsung tanpa reload halaman agar modal Kelola ODP tetap terbuka
      if (typeof setData === 'function') {
        setData(prev => {
          const currentList = Array.isArray(prev.odpData) ? [...prev.odpData] : [];
          const indexByCode = new Map();
          const indexById = new Map();

          currentList.forEach((o, idx) => {
            const codeKey = cleanOdpStr(o.kodeOdp || o.kode_odp || o.label || '').toUpperCase();
            if (codeKey) indexByCode.set(codeKey, idx);
            if (o.id !== undefined && o.id !== null) indexById.set(String(o.id), idx);
          });

          savedDbRows.forEach(row => {
            const kOdp = row.kode_odp || row.kodeOdp || row.label || '';
            const kOdc = row.kode_odc || row.kodeOdc || '';
            const normalizedItem = {
              id: row.id ?? null,
              label: row.label || kOdp,
              latitude: row.latitude ?? '',
              longitude: row.longitude ?? '',
              portTerpakai: Number(row.port_terpakai ?? row.portTerpakai ?? 0) || 0,
              port_terpakai: Number(row.port_terpakai ?? row.portTerpakai ?? 0) || 0,
              tahapPembangunan: row.tahap_pembangunan || row.tahapPembangunan || '',
              tahap_pembangunan: row.tahap_pembangunan || row.tahapPembangunan || '',
              kapasitas: Number(row.kapasitas) || 8,
              kodeOdp: kOdp,
              kode_odp: kOdp,
              kodeOdc: kOdc,
              kode_odc: kOdc,
              stasiun: row.stasiun || ''
            };

            const codeKey = cleanOdpStr(kOdp).toUpperCase();
            const existingIdx = (codeKey && indexByCode.has(codeKey))
              ? indexByCode.get(codeKey)
              : (row.id !== undefined && row.id !== null && indexById.has(String(row.id)) ? indexById.get(String(row.id)) : -1);

            if (existingIdx !== -1) {
              currentList[existingIdx] = { ...currentList[existingIdx], ...normalizedItem };
            } else {
              const newIdx = currentList.length;
              currentList.push(normalizedItem);
              if (codeKey) indexByCode.set(codeKey, newIdx);
              if (normalizedItem.id !== null) indexById.set(String(normalizedItem.id), newIdx);
            }
          });

          setCachedData('otas_odp_cache_v5', currentList);
          return { ...prev, odpData: currentList };
        });
      }

      try {
        logActivity({
          module: 'ODP Coverage',
          action: 'UPLOAD_ODP',
          description: `Menambahkan/memperbarui ${records.length} data ODP (${records[0]?.stasiun || '-'} - ${records[0]?.tahap_pembangunan || '-'})`,
          metadata: { count: records.length, stasiun: records[0]?.stasiun || null, tahap: records[0]?.tahap_pembangunan || null }
        });
      } catch (_logErr) {}

      setIsUploadSuccess(true);
      setSyncToast({
        show: true,
        type: 'success',
        message: `Berhasil menyimpan ${payloadToSend.length} data ODP ke Supabase!`
      });
      setTimeout(() => {
        setIsUploadSuccess(false);
        setParsedExcelData([]);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setInputTahap(manageTahapFilter || '');
        setIsNewTahap(false);
        setIsManualNewTahap(false);
        setManualNewTahapInput('');
        setManualOdpRows([{ kodeOdp: '', kodeOdc: '', kapasitas: 8, latitude: '', longitude: '', isOdcCustom: false }]);
      }, 1500);
      setTimeout(() => {
        setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev);
      }, 4000);
    } catch (error) {
      console.error("Upload ODP error:", error);
      const friendlyMsg = formatHumanErrorMessage(error, 'Gagal mengupload data');
      setSyncToast({ show: true, type: 'error', message: friendlyMsg });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 5000);
    } finally {
      setIsUploading(false);
    }
  };

  // Daftar seluruh tahap pembangunan unik (disinkronkan dari data resmi PO Release stasiun terpilih dan data ODP)
  const allTahapList = useMemo(() => {
    const set = new Set();
    let poList = data?.detailPoData || [];
    if (manageStationFilter) {
      poList = poList.filter(p => isStationMatch(p.stasiun, manageStationFilter));
    }
    poList.forEach(p => {
      const t = String(p.tahapPembangunan || p.tahap_pembangunan || '').trim();
      if (t) set.add(t);
    });

    // Tambahkan juga dari odpData agar tahap yang sudah memiliki ODP pasti selalu ada di opsi filter
    let list = data?.odpData || [];
    if (manageStationFilter) {
      list = list.filter(o => isStationMatch(o.stasiun, manageStationFilter));
    }
    list.forEach(o => {
      const t = String(o.tahapPembangunan || o.tahap_pembangunan || o.Tahap || '').trim();
      if (t) set.add(t);
    });

    return Array.from(set).sort();
  }, [data?.detailPoData, data?.odpData, manageStationFilter]);

  // Hitung jumlah ODP riil per tahap untuk stasiun yang sedang dipilih pada modal Kelola ODP
  const odpCountByTahapInStation = useMemo(() => {
    let list = data?.odpData || [];
    if (manageStationFilter) {
      list = list.filter(o => isStationMatch(o.stasiun, manageStationFilter));
    }
    const counts = {};
    list.forEach(o => {
      const t = normalizeTahapStr(o.tahapPembangunan || o.tahap_pembangunan || o.Tahap || '');
      if (t) {
        counts[t] = (counts[t] || 0) + 1;
      }
    });
    return counts;
  }, [data?.odpData, manageStationFilter]);

  // Data ODP terfilter untuk modal Kelola ODP (Lazy - hanya diproses saat modal terbuka)
  const filteredManageOdps = useMemo(() => {
    if (!showManageOdpModal) return [];

    let list = data?.odpData || [];

    // Deduplikasi list ODP berdasarkan kode ODP unik agar tidak ada duplikasi data di modal
    const seenCodes = new Set();
    const uniqueList = [];
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      const k = cleanOdpStr(o.kodeOdp || o.label || o.kode_odp);
      if (k) {
        if (!seenCodes.has(k)) {
          seenCodes.add(k);
          uniqueList.push(o);
        }
      } else {
        uniqueList.push(o);
      }
    }
    list = uniqueList;

    if (manageStationFilter) {
      list = list.filter(o => isStationMatch(o.stasiun, manageStationFilter));
    }
    if (manageTahapFilter) {
      const targetTahap = normalizeTahapStr(manageTahapFilter);
      list = list.filter(o => normalizeTahapStr(o.tahapPembangunan || o.tahap_pembangunan || o.Tahap) === targetTahap);
    }
    if (deferredManageSearch.trim()) {
      const q = deferredManageSearch.trim().toLowerCase();
      list = list.filter(o =>
        String(o.kodeOdp || o.kode_odp || '').toLowerCase().includes(q) ||
        String(o.label || '').toLowerCase().includes(q) ||
        String(o.kodeOdc || o.kode_odc || '').toLowerCase().includes(q) ||
        String(o.stasiun || '').toLowerCase().includes(q) ||
        String(o.tahapPembangunan || o.tahap_pembangunan || o.Tahap || '').toLowerCase().includes(q)
      );
    }
    if (manageSortKey) {
      list = [...list].sort((a, b) => {
        let comp = 0;
        if (manageSortKey === 'kodeOdp') {
          const valA = String(a.kodeOdp || a.label || a.kode_odp || '');
          const valB = String(b.kodeOdp || b.label || b.kode_odp || '');
          comp = naturalCollator.compare(valA, valB);
        } else if (manageSortKey === 'kodeOdc') {
          const valA = String(a.kodeOdc || a.kode_odc || '');
          const valB = String(b.kodeOdc || b.kode_odc || '');
          comp = naturalCollator.compare(valA, valB);
        } else if (manageSortKey === 'port') {
          const aKey = cleanOdpStr(a.kodeOdp || a.label || a.kode_odp);
          const bKey = cleanOdpStr(b.kodeOdp || b.label || b.kode_odp);
          const aTerpakai = customerCountByOdp[aKey] !== undefined ? customerCountByOdp[aKey] : (Number(a.portTerpakai ?? a.port_terpakai) || 0);
          const bTerpakai = customerCountByOdp[bKey] !== undefined ? customerCountByOdp[bKey] : (Number(b.portTerpakai ?? b.port_terpakai) || 0);
          const aKap = Number(a.kapasitas) || 8;
          const bKap = Number(b.kapasitas) || 8;
          const aPct = aKap > 0 ? (aTerpakai / aKap) : 0;
          const bPct = bKap > 0 ? (bTerpakai / bKap) : 0;
          comp = (aPct - bPct) || (aTerpakai - bTerpakai);
        }
        return manageSortOrder === 'desc' ? -comp : comp;
      });
    }
    return list;
  }, [showManageOdpModal, data?.odpData, customerCountByOdp, manageStationFilter, manageTahapFilter, deferredManageSearch, manageSortKey, manageSortOrder]);

  const MANAGE_ITEMS_PER_PAGE = 12;
  const totalManagePages = Math.max(1, Math.ceil(filteredManageOdps.length / MANAGE_ITEMS_PER_PAGE));
  const paginatedManageOdps = useMemo(() => {
    const start = (managePage - 1) * MANAGE_ITEMS_PER_PAGE;
    return filteredManageOdps.slice(start, start + MANAGE_ITEMS_PER_PAGE);
  }, [filteredManageOdps, managePage]);

  // Handler sinkronisasi port terpakai HANYA untuk ODP yang sesuai filter terpilih
  const handleSyncPortsFromPelanggan = async () => {
    const targetOdps = filteredManageOdps || [];
    if (targetOdps.length === 0) {
      setSyncToast({
        show: true,
        type: 'error',
        message: 'Tidak ada data ODP yang sesuai dengan filter untuk disinkronkan.'
      });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
      return;
    }

    setIsSyncingPorts(true);
    try {
      const toUpdate = [];
      const targetIds = new Set();
      const targetCodes = new Set();

      targetOdps.forEach(o => {
        if (o.id) targetIds.add(o.id);
        const k = cleanOdpStr(o.kodeOdp || o.label || o.kode_odp);
        if (k) targetCodes.add(k);

        const actualCount = customerCountByOdp[k] || 0;
        const currentCount = Number(o.portTerpakai ?? o.port_terpakai) || 0;
        if (actualCount !== currentCount && o.id) {
          toUpdate.push({ id: o.id, kodeOdp: k, port_terpakai: actualCount });
        }
      });

      // Update ke database Supabase dalam chunk
      if (toUpdate.length > 0) {
        const chunkSize = 15;
        for (let i = 0; i < toUpdate.length; i += chunkSize) {
          const chunk = toUpdate.slice(i, i + chunkSize);
          await Promise.all(
            chunk.map(item =>
              supabase
                .from('odp')
                .update({ port_terpakai: item.port_terpakai })
                .eq('id', item.id)
            )
          );
        }
      }

      // Update state lokal HANYA untuk ODP yang termasuk dalam filter terpilih
      const updateMapById = new Map();
      const updateMapByCode = new Map();
      toUpdate.forEach(u => {
        updateMapById.set(u.id, u.port_terpakai);
        if (u.kodeOdp) updateMapByCode.set(u.kodeOdp, u.port_terpakai);
      });

      if (typeof setData === 'function') {
        setData(prev => {
          const updated = (prev.odpData || []).map(o => {
            const k = cleanOdpStr(o.kodeOdp || o.label || o.kode_odp);
            if (targetIds.has(o.id) || (k && targetCodes.has(k))) {
              const actualCount = customerCountByOdp[k] || 0;
              return {
                ...o,
                portTerpakai: actualCount,
                port_terpakai: actualCount
              };
            }
            return o;
          });
          setCachedData('otas_odp_cache_v5', updated);
          return { ...prev, odpData: updated };
        });
      }

      // Format label filter untuk toast konfirmasi
      const filterParts = [];
      if (manageStationFilter) filterParts.push(manageStationFilter);
      if (manageTahapFilter) filterParts.push(manageTahapFilter);
      if (manageSearch.trim()) filterParts.push(`"${manageSearch.trim()}"`);
      const filterLabel = filterParts.length > 0 ? ` (${filterParts.join(', ')})` : '';

      if (toUpdate.length === 0) {
        setSyncToast({
          show: true,
          type: 'success',
          message: `Port untuk seluruh ${targetOdps.length} ODP${filterLabel} sudah sesuai dengan data pelanggan riil.`
        });
      } else {
        setSyncToast({
          show: true,
          type: 'success',
          message: `Sinkronisasi selesai! ${toUpdate.length} dari ${targetOdps.length} ODP${filterLabel} berhasil diperbarui.`
        });
      }
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 4500);
    } catch (err) {
      console.error('Error syncing ports:', err);
      setSyncToast({
        show: true,
        type: 'error',
        message: 'Gagal menyinkronkan port: ' + err.message
      });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 5000);
    } finally {
      setIsSyncingPorts(false);
    }
  };

  const handleOpenManageModal = () => {
    setManageStationFilter(selectedStation || '');
    setManageTahapFilter('');
    setManageSearch('');
    setManageSortKey('kodeOdp');
    setManageSortOrder('asc');
    setManagePage(1);
    setIsManageSelectMode(false);
    setSelectedManageOdpIds([]);
    setShowManageOdpModal(true);
  };

  const handleOpenEdit = (odp) => {
    setEditingOdp({
      id: odp.id,
      label: odp.label || odp.kodeOdp || '',
      kode_odp: odp.kodeOdp || odp.kode_odp || odp.label || '',
      kode_odc: odp.kodeOdc || odp.kode_odc || '',
      tahap_pembangunan: odp.tahapPembangunan || odp.tahap_pembangunan || '',
      kapasitas: Number(odp.kapasitas) || 8,
      port_terpakai: Number(odp.portTerpakai ?? odp.port_terpakai) || 0,
      latitude: odp.latitude || '',
      longitude: odp.longitude || '',
      stasiun: odp.stasiun || selectedStation || ''
    });
  };

  const handleSaveEditOdp = async (e) => {
    e?.preventDefault();
    if (!editingOdp || !editingOdp.id) return;
    setIsSavingEdit(true);
    try {
      const payload = {
        label: editingOdp.label.trim(),
        kode_odp: editingOdp.kode_odp.trim(),
        kode_odc: editingOdp.kode_odc.trim(),
        tahap_pembangunan: editingOdp.tahap_pembangunan.trim(),
        kapasitas: Number(editingOdp.kapasitas) || 8,
        latitude: String(editingOdp.latitude || '').trim(),
        longitude: String(editingOdp.longitude || '').trim(),
        stasiun: toProperCase(editingOdp.stasiun.trim())
      };

      const { error } = await supabase
        .from('odp')
        .update(payload)
        .eq('id', editingOdp.id);

      if (error) throw error;

      if (typeof setData === 'function') {
        setData(prev => {
          const updated = (prev.odpData || []).map(o => o.id === editingOdp.id ? {
            ...o,
            ...payload,
            kodeOdp: payload.kode_odp,
            kodeOdc: payload.kode_odc,
            tahapPembangunan: payload.tahap_pembangunan
          } : o);
          setCachedData('otas_odp_cache_v5', updated);
          return { ...prev, odpData: updated };
        });
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'ODP Coverage',
        action: 'UPDATE_ODP',
        description: `Memperbarui data ODP ${payload.kode_odp} (Stasiun: ${payload.stasiun}, Tahap: ${payload.tahap_pembangunan})`,
        metadata: payload
      });

      setSyncToast({ show: true, type: 'success', message: `ODP ${payload.kode_odp} berhasil diperbarui!` });
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3500);
      setEditingOdp(null);
    } catch (err) {
      console.error("Gagal update ODP:", err);
      setSyncToast({ show: true, type: 'error', message: formatHumanErrorMessage(err, 'Gagal update ODP') });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteOdp = async () => {
    if (!deletingOdp || !deletingOdp.id) return;
    setIsDeletingOdp(true);
    try {
      const { error } = await supabase
        .from('odp')
        .delete()
        .eq('id', deletingOdp.id);

      if (error) throw error;

      if (typeof setData === 'function') {
        setData(prev => {
          const filtered = (prev.odpData || []).filter(o => o.id !== deletingOdp.id);
          setCachedData('otas_odp_cache_v5', filtered);
          return { ...prev, odpData: filtered };
        });
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'ODP Coverage',
        action: 'HAPUS_ODP',
        description: `Menghapus ODP ${deletingOdp.kodeOdp || deletingOdp.label || deletingOdp.id} (Stasiun: ${deletingOdp.stasiun || '-'})`,
        metadata: deletingOdp
      });

      setSyncToast({ show: true, type: 'success', message: `ODP ${deletingOdp.kodeOdp || deletingOdp.label} berhasil dihapus!` });
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3500);
      setDeletingOdp(null);
    } catch (err) {
      console.error("Gagal hapus ODP:", err);
      setSyncToast({ show: true, type: 'error', message: formatHumanErrorMessage(err, 'Gagal menghapus ODP') });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
    } finally {
      setIsDeletingOdp(false);
    }
  };

  const uniqueTahapInFilter = useMemo(() => {
    return Array.from(new Set(filteredManageOdps.map(o => o.tahapPembangunan || o.tahap_pembangunan || o.Tahap))).filter(Boolean).sort();
  }, [filteredManageOdps]);

  const targetMassDeleteOdps = useMemo(() => {
    if (isManageSelectMode && selectedManageOdpIds.length > 0) {
      const idSet = new Set(selectedManageOdpIds);
      return (data?.odpData || []).filter(o => idSet.has(o.id));
    }
    if (massDeleteTahap === 'ALL') return filteredManageOdps;
    return filteredManageOdps.filter(o => (o.tahapPembangunan || o.tahap_pembangunan || o.Tahap) === massDeleteTahap);
  }, [isManageSelectMode, selectedManageOdpIds, data?.odpData, filteredManageOdps, massDeleteTahap]);

  const handleMassDeleteOdp = async () => {
    if (!targetMassDeleteOdps || targetMassDeleteOdps.length === 0) return;
    setIsMassDeleting(true);
    try {
      const idsToDelete = targetMassDeleteOdps.map(o => o.id);

      const BATCH_SIZE = 200;
      for (let i = 0; i < idsToDelete.length; i += BATCH_SIZE) {
        const batch = idsToDelete.slice(i, i + BATCH_SIZE);
        const { error } = await supabase.from('odp').delete().in('id', batch);
        if (error) throw error;
      }

      if (typeof setData === 'function') {
        setData(prev => {
          const filtered = (prev.odpData || []).filter(o => !idsToDelete.includes(o.id));
          setCachedData('otas_odp_cache_v5', filtered);
          return { ...prev, odpData: filtered };
        });
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'ODP Coverage',
        action: 'BATCH_DELETE_ODP',
        description: `Menghapus massal ${idsToDelete.length} ODP (Stasiun: ${manageStationFilter || 'Semua'}, Tahap: ${massDeleteTahap || 'Semua'})`,
        metadata: { count: idsToDelete.length, ids: idsToDelete }
      });

      setSyncToast({ show: true, type: 'success', message: `${idsToDelete.length} ODP berhasil dihapus!` });
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3500);
      setShowMassDeleteModal(false);
      setIsManageSelectMode(false);
      setSelectedManageOdpIds([]);
      setManagePage(1);
    } catch (err) {
      console.error("Gagal hapus ODP massal:", err);
      setSyncToast({ show: true, type: 'error', message: formatHumanErrorMessage(err, 'Gagal menghapus ODP massal') });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
    } finally {
      setIsMassDeleting(false);
    }
  };

  const handleMassUpdateTahap = async () => {
    if (!filteredManageOdps || filteredManageOdps.length === 0) return;
    const cleanNewTahap = String(massUpdateNewTahap || '').trim();
    if (!cleanNewTahap) {
      alert('Nama tahap pembangunan tujuan tidak boleh kosong.');
      return;
    }

    setIsMassUpdatingTahap(true);
    try {
      const idsToUpdate = filteredManageOdps.map(o => o.id);
      const odpCodes = Array.from(new Set(filteredManageOdps.map(o => cleanOdpStr(o.kodeOdp || o.label || o.kode_odp)).filter(Boolean)));

      const BATCH_SIZE = 200;
      for (let i = 0; i < idsToUpdate.length; i += BATCH_SIZE) {
        const batch = idsToUpdate.slice(i, i + BATCH_SIZE);
        const { error } = await supabase.from('odp').update({ tahap_pembangunan: cleanNewTahap }).in('id', batch);
        if (error) throw error;
      }

      // Sinkronkan juga ke data_pelanggan agar tidak pernah terjadi inkonsistensi nama tahap
      if (odpCodes.length > 0) {
        for (let i = 0; i < odpCodes.length; i += BATCH_SIZE) {
          const batchOdp = odpCodes.slice(i, i + BATCH_SIZE);
          await supabase.from('data_pelanggan').update({ tahap_pembangunan: cleanNewTahap }).in('odp', batchOdp);
        }
      }

      if (typeof setData === 'function') {
        setData(prev => {
          const updatedOdp = (prev.odpData || []).map(o => idsToUpdate.includes(o.id) ? { ...o, tahap_pembangunan: cleanNewTahap, tahapPembangunan: cleanNewTahap } : o);
          setCachedData('otas_odp_cache_v5', updatedOdp);

          const odpSet = new Set(odpCodes.map(c => cleanOdpStr(c)));
          const updatedPel = (prev.pelangganData || []).map(p => {
            const pKey = cleanOdpStr(p.odp || p.odpAktual || p.kodeOdp || '');
            if (pKey && odpSet.has(pKey)) {
              return { ...p, tahapPembangunan: cleanNewTahap, tahap_pembangunan: cleanNewTahap };
            }
            return p;
          });
          setCachedData('otas_pelanggan_cache_v15', updatedPel);

          return { ...prev, odpData: updatedOdp, pelangganData: updatedPel };
        });
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'ODP Coverage',
        action: 'BATCH_GANTI_TAHAP_ODP',
        description: `Mengubah massal tahap pembangunan ${idsToUpdate.length} ODP & pelanggan ke "${cleanNewTahap}"`,
        metadata: { count: idsToUpdate.length, newTahap: cleanNewTahap }
      });

      setSyncToast({ show: true, type: 'success', message: `${idsToUpdate.length} ODP & pelanggan terkait berhasil diubah ke "${cleanNewTahap}"!` });
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3500);
      setShowMassUpdateTahapModal(false);
      setMassUpdateNewTahap('');
      setManageTahapFilter(cleanNewTahap);
    } catch (err) {
      console.error("Gagal ubah tahap ODP massal:", err);
      setSyncToast({ show: true, type: 'error', message: formatHumanErrorMessage(err, 'Gagal mengubah tahap ODP') });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
    } finally {
      setIsMassUpdatingTahap(false);
    }
  };

  // Daftar tahap pembangunan resmi dari PO Release untuk modal ubah tahap massal
  const massUpdateAvailableTahaps = useMemo(() => {
    const st = manageStationFilter || selectedStation;
    let poList = data?.detailPoData || [];
    if (st) {
      poList = poList.filter(p => isStationMatch(p.stasiun, st));
    }
    const set = new Set();
    poList.forEach(p => {
      const t = String(p.tahapPembangunan || p.tahap_pembangunan || '').trim();
      if (t) set.add(t);
    });
    if (set.size === 0) {
      (data?.odpData || []).forEach(o => {
        if (!st || isStationMatch(o.stasiun, st)) {
          const t = String(o.tahapPembangunan || o.tahap_pembangunan || '').trim();
          if (t) set.add(t);
        }
      });
    }
    return Array.from(set).sort();
  }, [data?.detailPoData, data?.odpData, manageStationFilter, selectedStation]);

  // 1. Dapatkan daftar Stasiun Unik
  const uniqueStations = useMemo(() => {
    let rawStations = [];
    if (data && data.stationData && data.stationData.length > 0) {
      rawStations = data.stationData.map(s => s.stasiun).filter(Boolean);
    } else if (data && data.pelangganData && data.pelangganData.length > 0) {
      rawStations = data.pelangganData.map(p => p.stasiun).filter(Boolean);
    }

    if (rawStations.length === 0) {
      rawStations = ['Alastua', 'Kaliwungu', 'Kradenan', 'Krengseng', 'Wadu']; // Fallback stasiun bawaan
    }

    const properStations = rawStations.map(st => toProperCase(st));
    const finalUnique = [...new Set(properStations)].sort();
    return finalUnique;
  }, [data?.stationData, data?.pelangganData]);

  // Set default station to the first one available
  useEffect(() => {
    if (uniqueStations.length > 0 && !selectedStation) {
      setSelectedStation(uniqueStations[0]);
    }
  }, [uniqueStations]);

  // Tahap pembangunan unik untuk stasiun terpilih di form manual - Disinkronkan dari data resmi PO Release
  const manualAvailableTahaps = useMemo(() => {
    const st = manualStation || manageStationFilter || selectedStation;
    let poList = data?.detailPoData || [];
    if (st) {
      poList = poList.filter(p => isStationMatch(p.stasiun, st));
    }
    const set = new Set();
    poList.forEach(p => {
      const t = String(p.tahapPembangunan || p.tahap_pembangunan || '').trim();
      if (t) set.add(t);
    });
    // Fallback jika detailPoData belum terisi
    if (set.size === 0) {
      let list = data?.odpData || [];
      if (st) {
        list = list.filter(o => isStationMatch(o.stasiun, st));
      }
      list.forEach(o => {
        const t = String(o.tahapPembangunan || o.tahap_pembangunan || o.Tahap || '').trim();
        if (t) set.add(t);
      });
    }
    return Array.from(set).sort();
  }, [data?.detailPoData, data?.odpData, manualStation, manageStationFilter, selectedStation]);

  const handleAddManualRow = () => {
    setManualOdpRows(prev => [
      ...prev,
      { kodeOdp: '', kodeOdc: '', kapasitas: 8, latitude: '', longitude: '', isOdcCustom: false }
    ]);
  };

  const handleRemoveManualRow = (index) => {
    if (manualOdpRows.length <= 1) return;
    setManualOdpRows(prev => prev.filter((_, i) => i !== index));
  };

  const handleKodeOdpChange = (index, val) => {
    setManualOdpRows(prev => {
      const next = [...prev];
      const row = { ...next[index] };
      row.kodeOdp = val;
      if (!row.isOdcCustom) {
        const clean = cleanOdpStr(val);
        if (clean.includes('_L')) {
          row.kodeOdc = clean.substring(0, clean.lastIndexOf('_L'));
        } else {
          row.kodeOdc = clean;
        }
      }
      next[index] = row;
      return next;
    });
  };

  const handleKodeOdcChange = (index, val) => {
    setManualOdpRows(prev => {
      const next = [...prev];
      next[index] = { ...next[index], kodeOdc: val, isOdcCustom: true };
      return next;
    });
  };

  const handleLatChange = (index, val) => {
    setManualOdpRows(prev => {
      const next = [...prev];
      const row = { ...next[index] };
      // Cek jika user mem-paste koordinat gabungan lat, lng (misal "-7.03747, 110.5527")
      const parts = val.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
      if (parts.length >= 2 && !isNaN(parseFloat(parts[0])) && !isNaN(parseFloat(parts[1]))) {
        let v1 = parseFloat(parts[0]);
        let v2 = parseFloat(parts[1]);
        if (v1 < 0 && v2 > 0) {
          row.latitude = String(v1);
          row.longitude = String(v2);
        } else if (v2 < 0 && v1 > 0) {
          row.latitude = String(v2);
          row.longitude = String(v1);
        } else {
          row.latitude = String(v1);
          row.longitude = String(v2);
        }
      } else {
        row.latitude = val;
      }
      next[index] = row;
      return next;
    });
  };

  const handleSubmitManualOdp = async () => {
    const targetStation = (manualStation || manageStationFilter || selectedStation || '').trim();
    if (!targetStation) {
      setSyncToast({ show: true, type: 'error', message: 'Silakan pilih stasiun tujuan terlebih dahulu.' });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
      return;
    }

    const effectiveTahap = (isManualNewTahap ? manualNewTahapInput : manualTahap).trim();
    if (!effectiveTahap) {
      setSyncToast({ show: true, type: 'error', message: 'Silakan pilih atau isi tahap pembangunan.' });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
      return;
    }

    const validRows = manualOdpRows.filter(r => r.kodeOdp && r.kodeOdp.trim());
    if (validRows.length === 0) {
      setSyncToast({ show: true, type: 'error', message: 'Masukkan minimal 1 data ODP (Kode ODP wajib diisi).' });
      setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
      return;
    }

    for (let i = 0; i < validRows.length; i++) {
      const r = validRows[i];
      const latNum = parseFloat(r.latitude);
      const lngNum = parseFloat(r.longitude);
      if (isNaN(latNum) || isNaN(lngNum) || latNum === 0 || lngNum === 0) {
        setSyncToast({
          show: true,
          type: 'error',
          message: `Koordinat (Lat/Long) untuk ODP "${r.kodeOdp.trim()}" belum valid.`
        });
        setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4500);
        return;
      }
    }

    const existingOdpMap = new Map();
    (data.odpData || []).forEach(o => {
      const key = String(o.kodeOdp || o.kode_odp || o.label || '').trim().toLowerCase();
      if (key) existingOdpMap.set(key, o);
    });

    const finalPayload = validRows.map(row => {
      const cleanCode = cleanOdpStr(row.kodeOdp.trim());
      const key = cleanCode.toLowerCase();
      const existing = existingOdpMap.get(key);
      const odcCode = (row.kodeOdc || '').trim() || (cleanCode.includes('_L') ? cleanCode.substring(0, cleanCode.lastIndexOf('_L')) : cleanCode);

      let lat = parseFloat(row.latitude);
      let lng = parseFloat(row.longitude);
      if (lat > 0 && lng < 0) {
        const tmp = lat; lat = lng; lng = tmp;
      }

      return {
        id: existing?.id || undefined,
        label: cleanCode,
        kode_odp: cleanCode,
        kode_odc: odcCode,
        kapasitas: Number(row.kapasitas) || 8,
        port_terpakai: existing?.port_terpakai || existing?.portTerpakai || 0,
        latitude: String(lat),
        longitude: String(lng),
        stasiun: targetStation,
        tahap_pembangunan: effectiveTahap
      };
    });

    setUploadedCount(finalPayload.length);
    await handleUploadPayload(finalPayload);
  };

  const handleSubmitExcelOdp = async () => {
    if (parsedExcelData.length === 0) return;
    const effectiveTahap = (manageTahapFilter || inputTahap).trim();
    if (!effectiveTahap) return;

    const existingOdpMap = new Map();
    (data.odpData || []).forEach(o => {
      const key = String(o.kodeOdp || o.kode_odp || o.label || '').trim().toLowerCase();
      if (key) existingOdpMap.set(key, o);
    });

    const targetStation = manageStationFilter || selectedStation || '';

    const finalPayload = parsedExcelData.map(odp => {
      const key = String(odp.kode_odp || odp.label || '').trim().toLowerCase();
      const existing = existingOdpMap.get(key);
      return {
        ...odp,
        id: existing?.id || undefined,
        stasiun: targetStation || odp.stasiun || '',
        tahap_pembangunan: effectiveTahap
      };
    });

    setUploadedCount(finalPayload.length);
    await handleUploadPayload(finalPayload);
  };

  const isSaveDisabled = addOdpTab === 'manual'
    ? (
      !(manualStation || manageStationFilter || selectedStation) ||
      !(isManualNewTahap ? manualNewTahapInput.trim() : manualTahap.trim()) ||
      manualOdpRows.every(r => !r.kodeOdp || !r.kodeOdp.trim())
    )
    : (
      parsedExcelData.length === 0 ||
      !(manageTahapFilter || inputTahap).trim()
    );

  // 2. OLAH DATA ODP DARI DATABASE MENGGUNAKAN GROUPING ODC
  const okupansiData = useMemo(() => {
    if (!selectedStation) return { odcs: [], kpi: {} };

    // Ambil data asli murni dari Apps Script (Database)
    let stationOdps = (data.odpData || []).filter(odp => {
      const odpSt = String(odp.stasiun || '').toLowerCase().trim();
      const selSt = String(selectedStation).toLowerCase().trim();
      return odpSt === selSt ||
        (selSt === 'semarang tawang' && odpSt === 'tawang') ||
        (selSt === 'tawang' && odpSt === 'semarang tawang');
    });

    const odcMap = {};
    let totalOdcKapasitas = 0;
    let totalOdcTerpakai = 0;

    // Deduplikasi ODP stasiun agar tidak pernah ada ODP ganda yang menambah kapasitas ODC
    const seenOdpCodes = new Set();
    const uniqueStationOdps = [];
    stationOdps.forEach(odp => {
      const k = cleanOdpStr(odp.kodeOdp || odp.label || odp['Kode ODP'] || odp.kode_odp);
      if (k && !seenOdpCodes.has(k)) {
        seenOdpCodes.add(k);
        uniqueStationOdps.push(odp);
      }
    });

    // 2. Mapping & Grouping berdasarkan Kode ODC
    uniqueStationOdps.forEach(odp => {
      const rawOdc = odp.kodeOdc || odp['Kode ODC'] || odp.KodeOdc || 'TANPA-ODC';
      const odcCode = rawOdc !== 'TANPA-ODC' ? cleanOdpStr(rawOdc) : 'TANPA-ODC';
      const odpLabel = odp.kodeOdp || odp['Kode ODP'] || odp.label || odp.Label || 'ODP-UNKNOWN';
      const kapasitas = Number(odp.kapasitas || odp.Kapasitas) || 0;
      const odpCleanKey = cleanOdpStr(odpLabel || odp.kodeOdp || odp.label);
      const countFromCust = odpWithCustomersSet?.has(odpCleanKey)
        ? (customerCountByOdp[odpCleanKey] || 0)
        : customerCountByOdp[odpCleanKey];
      const terpakai = countFromCust !== undefined ? countFromCust : (Number(odp.portTerpakai || odp['Port Terpakai'] || odp.port_terpakai) || 0);

      // Short Label ODC
      let shortOdcLabel = odcCode;
      const odcMatch = odcCode.match(/\d+$/);
      if (odcMatch) {
        shortOdcLabel = "ODC " + odcMatch[0];
      }

      if (!odcMap[odcCode]) {
        odcMap[odcCode] = {
          label: odcCode,
          shortLabel: shortOdcLabel,
          kapasitas: 0,
          terpakai: 0,
          tersisa: 0,
          percent: 0,
          odps: []
        };
      }

      const tersisa = Math.max(0, kapasitas - terpakai);
      const percent = kapasitas > 0 ? (terpakai / kapasitas) * 100 : 0;

      // Short Label ODP
      let shortOdpLabel = odpLabel;
      const odpMatch = odpLabel.match(/L\d+$/i);
      if (odpMatch) {
        shortOdpLabel = odpMatch[0].toUpperCase();
      } else {
        const odpParts = odpLabel.split('_');
        if (odpParts.length > 1) {
          shortOdpLabel = odpParts[odpParts.length - 1];
        }
      }

      // --- PERBAIKAN: MEMASUKKAN LATITUDE & LONGITUDE KE DATA ODP ---
      odcMap[odcCode].odps.push({
        label: odpLabel,
        originalLabel: odp.label, // SIMPAN NAMA ODP LAMA!
        stasiun: odp.stasiun,     // SIMPAN STASIUN!
        kodeOdp: odp.kodeOdp,
        shortLabel: shortOdpLabel,
        tahapPembangunan: odp.tahapPembangunan || odp.tahap_pembangunan || odp['Tahap Pembangunan'] || 'Tanpa Tahap',
        kapasitas: kapasitas,
        terpakai: terpakai,
        tersisa: tersisa,
        percent: percent,
        latitude: odp.latitude || '',   // <--- KABEL TERSAMBUNG!
        longitude: odp.longitude || '', // <--- KABEL TERSAMBUNG!
        raw: odp
      });

      odcMap[odcCode].kapasitas += kapasitas;
      odcMap[odcCode].terpakai += terpakai;
    });

    // 3. Finalisasi Data dan Pengurutan (Sorting)
    const odcs = Object.values(odcMap).map(odc => {
      odc.tersisa = Math.max(0, odc.kapasitas - odc.terpakai);
      odc.percent = odc.kapasitas > 0 ? (odc.terpakai / odc.kapasitas) * 100 : 0;

      odc.odps.sort((a, b) => naturalCollator.compare(a.label, b.label));

      totalOdcKapasitas += odc.kapasitas;
      totalOdcTerpakai += odc.terpakai;

      return odc;
    });

    odcs.sort((a, b) => naturalCollator.compare(a.label, b.label));

    const kpi = {
      totalOdc: odcs.length,
      totalOdp: uniqueStationOdps.length,
      totalKapasitas: totalOdcKapasitas,
      totalTerpakai: totalOdcTerpakai,
      occupancyRate: totalOdcKapasitas > 0 ? ((totalOdcTerpakai / totalOdcKapasitas) * 100).toFixed(1) : 0
    };

    const existingTahapList = [...new Set(uniqueStationOdps.map(o => o.tahapPembangunan || o.tahap_pembangunan || o.Tahap || '').filter(t => String(t).trim() !== ''))].sort((a, b) => naturalCollator.compare(a, b));

    return { odcs, kpi, existingTahapList };
  }, [selectedStation, data?.odpData, customerCountByOdp, odpWithCustomersSet]);

  // Set ODC default saat data stasiun baru diload
  useEffect(() => {
    setSearchOdc('');
    if (okupansiData.odcs.length > 0) {
      setSelectedOdc(okupansiData.odcs[0]);
    } else {
      setSelectedOdc(null);
    }
  }, [okupansiData]);

  // Fitur Pencarian ODC (dengan deferred value agar responsif)
  const filteredOdcs = useMemo(() => {
    if (!deferredSearchOdc.trim()) return okupansiData.odcs;
    const q = deferredSearchOdc.toLowerCase().trim();
    return okupansiData.odcs.filter(odc =>
      odc.label.toLowerCase().includes(q)
    );
  }, [okupansiData.odcs, deferredSearchOdc]);

  // Pengelompokan ODC berdasarkan Tahap Pembangunan
  const groupedOdcs = useMemo(() => {
    const groups = {};
    filteredOdcs.forEach(odc => {
      let tahap = 'Tanpa Tahap Pembangunan';
      if (odc.odps && odc.odps.length > 0) {
        const firstOdp = odc.odps[0];
        const raw = firstOdp.raw || firstOdp;
        tahap = firstOdp.tahapPembangunan || raw.tahapPembangunan || raw.tahap_pembangunan || raw['Tahap Pembangunan'] || 'Tanpa Tahap Pembangunan';
      }
      if (!groups[tahap]) groups[tahap] = [];
      groups[tahap].push(odc);
    });

    return Object.keys(groups).sort((a, b) => naturalCollator.compare(a, b)).map(key => ({
      tahap: key,
      odcs: groups[key]
    }));
  }, [filteredOdcs]);

  // Helper untuk persentase bar + Badge Status
  const renderProgressBar = (terpakai, kapasitas) => {
    const percent = kapasitas > 0 ? (terpakai / kapasitas) * 100 : 0;
    let colorClass = "bg-emerald-500";
    let badgeClass = "bg-emerald-100 text-emerald-700 border-emerald-200";
    let statusText = "AMAN";

    if (percent >= 100) {
      colorClass = "bg-rose-500";
      badgeClass = "bg-rose-100 text-rose-700 border-rose-200";
      statusText = "PENUH";
    } else if (percent >= 75) {
      colorClass = "bg-amber-500";
      badgeClass = "bg-amber-100 text-amber-700 border-amber-200";
      statusText = "WASPADA";
    }

    return (
      <div className="flex flex-col gap-1 w-full max-w-[140px]">
        <div className="flex items-center justify-between">
          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badgeClass}`}>{statusText}</span>
          <span className="text-[10px] font-bold text-slate-500">{percent.toFixed(0)}%</span>
        </div>
        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-0.5">
          <div className={`h-full ${colorClass}`} style={{ width: `${Math.min(percent, 100)}%` }}></div>
        </div>
      </div>
    );
  };

  // Custom Tooltip untuk Chart Stacked
  const CustomOkupansiTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length > 0) {
      const data = payload[0].payload;
      const total = data.kapasitas;
      const percent = total > 0 ? ((data.terpakai / total) * 100).toFixed(1) : 0;
      return (
        <div className="bg-white p-3 rounded-lg shadow-xl border border-slate-100 min-w-[160px]">
          <p className="font-bold text-slate-800 text-sm border-b border-slate-50 pb-2 mb-2">{data.label}</p>
          <div className="space-y-1 text-xs font-semibold">
            <p className="flex justify-between text-slate-500"><span>Kapasitas:</span> <span>{data.kapasitas} Port</span></p>
            <p className="flex justify-between text-blue-600"><span>Terpakai:</span> <span>{data.terpakai} Port</span></p>
            <p className="flex justify-between text-emerald-600"><span>Tersisa:</span> <span>{data.tersisa} Port</span></p>
            <div className="pt-2 mt-2 border-t border-slate-50 flex justify-between items-center">
              <span className="text-slate-400">Okupansi</span>
              <span className={`px-2 py-0.5 rounded text-[10px] text-white ${percent >= 100 ? 'bg-rose-500' : percent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}`}>{percent}%</span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="w-full space-y-6 page-enter pb-8">

      {/* HEADER & FILTER */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 sm:p-2.5 bg-[#1e3a8a] text-white rounded-lg shrink-0 shadow-md">
            <Icon name="server" size={18} className="sm:w-5 sm:h-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-800 leading-tight">Manajemen Kapasitas & Okupansi</h2>
            <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5 sm:mt-0">Pantau ketersediaan port ODC dan ODP prioritas penuh</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto mt-1 sm:mt-0">
          <span className="text-sm font-bold text-slate-500 hidden sm:block">Pilih Stasiun:</span>
          <div className="relative flex-1 sm:flex-none sm:w-64 z-[60]">
            {isStationDropdownOpen && (
              <div className="fixed inset-0 z-[55]" onClick={() => setIsStationDropdownOpen(false)}></div>
            )}
            <div
              onClick={() => setIsStationDropdownOpen(!isStationDropdownOpen)}
              className={`w-full px-3 py-2 sm:px-4 sm:py-2.5 bg-white border ${isStationDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-xl text-xs sm:text-sm font-bold text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-50 relative z-[56] shadow-sm select-none`}
            >
              <div className="flex items-center gap-1.5 sm:gap-2 truncate">
                <Icon name="map-pin" size={14} className="text-blue-500 shrink-0 sm:w-4 sm:h-4" />
                <span className="truncate">{selectedStation || 'Memuat...'}</span>
              </div>
              <Icon name={isStationDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 sm:w-4 sm:h-4" />
            </div>

            {isStationDropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-full bg-white border border-slate-100 shadow-2xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-y-auto max-h-64">
                {uniqueStations.map((st, i) => (
                  <div
                    key={i}
                    onClick={() => { setSelectedStation(st); setIsStationDropdownOpen(false); }}
                    className={`px-3 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm cursor-pointer transition-colors flex items-center ${selectedStation === st ? 'bg-blue-50/50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                  >
                    {st}
                    {selectedStation === st && <Icon name="check" size={14} className="ml-auto text-blue-600 sm:w-4 sm:h-4" />}
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={handleOpenManageModal}
            className="w-auto shrink-0 px-3 py-2 sm:px-4 sm:py-2.5 bg-[#1e3a8a] text-white rounded-xl shadow-md hover:bg-[#172554] font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-all active:scale-95 cursor-pointer"
          >
            <Icon name="sliders" size={14} className="sm:w-4 sm:h-4" />
            <span className="text-xs sm:text-sm">Kelola ODP</span>
          </button>
        </div>
      </div>
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 sm:gap-4">
        <div className="bg-white py-2.5 px-2 sm:p-4 rounded-xl border border-slate-200/80 flex flex-col items-center text-center justify-center">
          <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5 sm:mb-1">Total ODC</p>
          <p className="text-lg sm:text-2xl font-black text-slate-800 leading-none">{okupansiData.kpi.totalOdc || 0}</p>
        </div>
        <div className="bg-white py-2.5 px-2 sm:p-4 rounded-xl border border-slate-200/80 flex flex-col items-center text-center justify-center">
          <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5 sm:mb-1">Total ODP</p>
          <p className="text-lg sm:text-2xl font-black text-slate-800 leading-none">{okupansiData.kpi.totalOdp || 0}</p>
        </div>
        <div className="bg-white py-2.5 px-2 sm:p-4 rounded-xl border border-slate-200/80 flex flex-col items-center text-center justify-center">
          <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5 sm:mb-1">Kapasitas (Port)</p>
          <p className="text-lg sm:text-2xl font-black text-slate-800 leading-none">{okupansiData.kpi.totalKapasitas || 0}</p>
        </div>
        <div className="bg-white py-2.5 px-2 sm:p-4 rounded-xl border border-slate-200/80 flex flex-col items-center text-center justify-center">
          <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5 sm:mb-1">Total Terpakai</p>
          <p className="text-lg sm:text-2xl font-black text-blue-600 leading-none">{okupansiData.kpi.totalTerpakai || 0}</p>
        </div>
        <div className={`py-2.5 px-2 sm:p-4 rounded-xl shadow-sm border flex flex-col items-center text-center justify-center col-span-2 md:col-span-1 ${Number(okupansiData.kpi.occupancyRate) >= 100 ? 'bg-rose-50 border-rose-200 text-rose-700' : Number(okupansiData.kpi.occupancyRate) >= 75 ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          <p className="text-[9px] sm:text-[10px] font-bold opacity-70 uppercase tracking-wider mb-0.5 sm:mb-1">Okupansi Keseluruhan</p>
          <p className="text-xl sm:text-2xl font-black leading-none">{okupansiData.kpi.occupancyRate || 0}%</p>
        </div>
      </div>

      {/* SECTION 1: GRAFIK & TABEL ODC */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Grafik ODC */}
        <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/80 flex flex-col">
          <div className="flex items-center justify-between mb-4 sm:mb-6">
            <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center">
              <Icon name="bar-chart-2" size={18} className="mr-2 text-blue-500" />
              Grafik Kapasitas ODC
            </h3>
            <div className="flex gap-4 text-[10px] font-bold">
              <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-sm bg-blue-500"></div> Terpakai</div>
              <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-sm bg-[#a7f3d0]"></div> Tersisa</div>
            </div>
          </div>

          <div className={`flex-1 w-full min-h-[260px] sm:min-h-[350px] overflow-x-auto custom-scrollbar flex ${filteredOdcs.length < 6 ? 'justify-center' : 'justify-start'}`}>
            {filteredOdcs.length > 0 ? (
              <div style={{
                width: filteredOdcs.length < 6 ? `${filteredOdcs.length * 80}px` : '100%',
                minWidth: filteredOdcs.length >= 6 ? `${filteredOdcs.length * 60}px` : 'auto',
                minHeight: '100%',
                height: '100%'
              }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={10} minHeight={260} debounce={50}>
                  <BarChart data={filteredOdcs} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="shortLabel" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} interval={0} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip content={<CustomOkupansiTooltip />} cursor={{ fill: '#f8fafc' }} />
                    <Bar dataKey="terpakai" stackId="a" fill="#3b82f6" radius={[0, 0, 4, 4]} maxBarSize={50} isAnimationActive={isInitialChartAnimationActive()} />
                    <Bar dataKey="tersisa" stackId="a" fill="#a7f3d0" radius={[4, 4, 0, 0]} maxBarSize={50} isAnimationActive={isInitialChartAnimationActive()} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm w-full">Tidak ada data grafik</div>
            )}
          </div>
        </div>

        {/* Tabel ODC */}
        <div className="bg-white rounded-xl border border-slate-200/80 flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-[#1e3a8a] text-white flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center">
              <Icon name="database" size={16} className="mr-2 text-cyan-400" />
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wider leading-tight">ODC {selectedStation}</h3>
                <span className="text-[9px] text-blue-200">Diurutkan berdasar penomoran</span>
              </div>
            </div>

            <div className="relative w-full sm:w-40 text-slate-700 shrink-0">
              <Icon name="search" size={12} className="absolute left-2 top-1/2 transform -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari ODC..."
                value={searchOdc}
                onChange={(e) => setSearchOdc(e.target.value)}
                className="w-full pl-6 pr-2 py-1.5 bg-white/90 border-none rounded text-xs focus:outline-none focus:ring-2 focus:ring-blue-400"
              />
            </div>
          </div>

          <div className="overflow-auto flex-1 max-h-[320px] sm:max-h-[400px] custom-scrollbar">
            <table className="w-full text-[10px] sm:text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 font-bold sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="pl-3 pr-1 py-2 sm:px-4 sm:py-3">LABEL ODC</th>
                  <th className="px-1 py-2 sm:px-4 sm:py-3 text-center">KAP.</th>
                  <th className="px-1 py-2 sm:px-4 sm:py-3 text-center">PAKAI</th>
                  <th className="px-1 py-2 sm:px-4 sm:py-3">STATUS & OKUPANSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groupedOdcs.length > 0 ? (
                  groupedOdcs.map((group, groupIdx) => {
                    const isCollapsed = !!collapsedTahap[group.tahap];
                    return (
                      <React.Fragment key={groupIdx}>
                        <tr
                          onClick={() => toggleTahap(group.tahap)}
                          className="bg-slate-100/90 hover:bg-slate-200/80 cursor-pointer font-bold text-slate-700 border-y border-slate-200/80 transition-colors select-none"
                        >
                          <td colSpan="4" className="pl-3 pr-1 py-1.5 sm:px-4 sm:py-2 text-[10px] sm:text-[11px] uppercase tracking-wider text-slate-700">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1 sm:gap-2">
                                <Icon name={isCollapsed ? "chevron-right" : "chevron-down"} size={14} className="text-slate-500 shrink-0 transition-transform" />
                                <Icon name="tag" size={12} className="text-blue-600 shrink-0 hidden sm:block" />
                                <span className="font-extrabold break-words">{group.tahap}</span>
                                <span className="text-[8px] sm:text-[10px] font-semibold text-slate-500 bg-white px-1 sm:px-1.5 py-0.5 rounded-full border border-slate-200 shadow-xs shrink-0">
                                  {group.odcs.length} ODC
                                </span>
                              </div>
                              <span className="text-[9px] sm:text-[10px] text-slate-400 font-normal hidden sm:inline shrink-0 pl-1">
                                {isCollapsed ? 'Klik untuk buka' : 'Klik untuk tutup'}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {!isCollapsed && group.odcs.map((odc, i) => (
                          <tr
                            key={`${groupIdx}-${i}`}
                            onClick={() => setSelectedOdc(odc)}
                            className={`cursor-pointer transition-colors ${selectedOdc?.label === odc.label ? 'bg-blue-50/70' : 'hover:bg-slate-50'}`}
                          >
                            <td className="pl-3 pr-1 py-2 sm:px-4 sm:py-3 font-bold text-slate-800 break-words">
                              <div className="flex items-center gap-1 sm:gap-2">
                                {selectedOdc?.label === odc.label && <div className="w-1.5 h-3 sm:h-4 bg-blue-500 rounded-full shrink-0"></div>}
                                <span className="break-all text-[9px] sm:text-xs leading-tight">{odc.label}</span>
                              </div>
                            </td>
                            <td className="px-1 py-2 sm:px-4 sm:py-3 text-center font-medium">{odc.kapasitas}</td>
                            <td className="px-1 py-2 sm:px-4 sm:py-3 text-center font-bold text-blue-600">{odc.terpakai}</td>
                            <td className="px-1 py-2 sm:px-4 sm:py-3">
                              <div className="w-full min-w-[70px]">
                                {renderProgressBar(odc.terpakai, odc.kapasitas)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="4" className="text-center py-10 text-slate-400">Pencarian "{searchOdc}" tidak ditemukan</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      {/* SECTION 2: GRAFIK & TABEL ODP */}
      {selectedOdc && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 animate-in slide-in-from-bottom-4 duration-500">

          <div className="bg-white rounded-xl border border-emerald-100 flex flex-col overflow-hidden order-2 lg:order-1 self-start w-full">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center">
                <Icon name="layers" size={16} className="mr-2 text-emerald-300" />
                <h3 className="font-bold text-sm uppercase tracking-wider leading-tight">{selectedOdc.label}</h3>
              </div>
              <span className="text-[10px] bg-emerald-900/30 px-2 py-1 rounded border border-emerald-600/50">
                Total: {selectedOdc.odps.length} ODP
              </span>
            </div>

            <div className="overflow-auto w-full max-h-[320px] sm:max-h-[400px] custom-scrollbar">
              <table className="w-full text-[10px] sm:text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 font-bold shadow-sm">
                  <tr>
                    <th className="pl-3 pr-1 py-2 sm:px-4 sm:py-3">LABEL ODP</th>
                    <th className="px-1 py-2 sm:px-4 sm:py-3 text-center">KAP.</th>
                    <th className="px-1 py-2 sm:px-4 sm:py-3 text-center">PAKAI</th>
                    <th className="px-1 py-2 sm:px-4 sm:py-3">STATUS & OKUPANSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedOdc.odps.map((odp, i) => (
                    <tr key={i} className="hover:bg-emerald-50/50 transition-colors">
                      <td className="pl-3 pr-1 py-2 sm:px-4 sm:py-3 font-bold text-slate-700 flex flex-col sm:flex-row items-start sm:items-center gap-1 sm:gap-2 break-words">
                        <span className="break-all text-[9px] sm:text-xs leading-tight">{odp.kodeOdp || odp.label}</span>
                        {odp.tahapPembangunan && odp.tahapPembangunan !== 'Tanpa Tahap' && (
                          <span className="text-[8px] sm:text-[9px] font-semibold text-slate-500 bg-slate-100 px-1 sm:px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                            {odp.tahapPembangunan}
                          </span>
                        )}
                      </td>
                      <td className="px-1 py-2 sm:px-4 sm:py-3 text-center font-medium">{odp.kapasitas}</td>
                      <td className="px-1 py-2 sm:px-4 sm:py-3 text-center font-bold text-blue-600">{odp.terpakai}</td>
                      <td className="px-1 py-2 sm:px-4 sm:py-3">
                        <div className="flex items-center justify-between gap-1 sm:gap-4 w-full min-w-[70px]">
                          <div className="flex-1">
                            {renderProgressBar(odp.terpakai, odp.kapasitas)}
                          </div>
                          <button
                            onClick={() => setSelectedOdpDetail(odp)}
                            className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-all cursor-pointer group shrink-0"
                            title="Lihat List Pelanggan"
                          >
                            <Icon name="chevron-right" size={16} className="sm:w-[18px] sm:h-[18px] group-hover:translate-x-0.5 transition-transform" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-black text-slate-800 border-t-2 border-slate-200">
                    <td className="pl-3 pr-1 py-2 sm:px-4 sm:py-3 text-[9px] sm:text-xs">
                      <span className="sm:hidden">TOTAL</span>
                      <span className="hidden sm:inline">TOTAL KESELURUHAN</span>
                    </td>
                    <td className="px-1 py-2 sm:px-4 sm:py-3 text-center">{selectedOdc.kapasitas}</td>
                    <td className="px-1 py-2 sm:px-4 sm:py-3 text-center text-blue-700">{selectedOdc.terpakai}</td>
                    <td className="px-1 py-2 sm:px-4 sm:py-3">
                      {renderProgressBar(selectedOdc.terpakai, selectedOdc.kapasitas)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-emerald-100 flex flex-col overflow-hidden order-1 lg:order-2 h-full">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center">
                <Icon name="bar-chart" size={16} className="mr-2 text-emerald-300" />
                <h3 className="font-bold text-sm uppercase tracking-wider leading-tight">
                  Kapasitas ODP ({selectedOdc.shortLabel})
                </h3>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 text-[10px] font-bold">
                <div className="flex items-center gap-1.5 bg-emerald-800/60 px-2 py-1 rounded border border-emerald-600/50">
                  <div className="w-2.5 h-2.5 rounded-sm bg-blue-400"></div> Terpakai
                </div>
                <div className="flex items-center gap-1.5 bg-emerald-800/60 px-2 py-1 rounded border border-emerald-600/50">
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#a7f3d0]"></div> Tersisa
                </div>
              </div>
            </div>

            <div className="p-3 sm:p-4 flex-1 flex flex-col min-h-0">
              <div className={`flex-1 min-h-[200px] lg:min-h-0 w-full overflow-x-auto custom-scrollbar flex ${selectedOdc.odps.length < 6 ? 'justify-center' : 'justify-start'}`}>
                <div style={{
                  width: selectedOdc.odps.length < 6 ? `${selectedOdc.odps.length * 70}px` : '100%',
                  minWidth: selectedOdc.odps.length >= 6 ? `${selectedOdc.odps.length * 50}px` : 'auto',
                  minHeight: '100%',
                  height: '100%'
                }}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={10} debounce={50}>
                    <BarChart data={selectedOdc.odps} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="shortLabel" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={5} interval={0} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                      <Tooltip content={<CustomOkupansiTooltip />} cursor={{ fill: '#f8fafc' }} />
                      <Bar dataKey="terpakai" stackId="a" fill="#3b82f6" radius={[0, 0, 4, 4]} maxBarSize={50} isAnimationActive={isInitialChartAnimationActive()} />
                      <Bar dataKey="tersisa" stackId="a" fill="#a7f3d0" radius={[4, 4, 0, 0]} maxBarSize={50} isAnimationActive={isInitialChartAnimationActive()} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* Render Modal Detail Pelanggan ODP dengan Mengirim Semua Data ODP Stasiun */}
      {selectedOdpDetail && (
        <OdpDetailModal
          odp={selectedOdpDetail}
          pelangganData={data.pelangganData}
          // KABEL BARU: Kita kirimkan semua ODP yang ada di stasiun terpilih ke dalam Modal
          allOdps={(data.odpData || []).filter(o => {
            const odpSt = String(o.stasiun || '').toLowerCase().trim();
            const selSt = String(selectedStation).toLowerCase().trim();
            return odpSt === selSt ||
              (selSt === 'semarang tawang' && odpSt === 'tawang') ||
              (selSt === 'tawang' && odpSt === 'semarang tawang');
          })}
          onClose={() => setSelectedOdpDetail(null)}
        />
      )}

      {/* MODAL UPLOAD & TAMBAH ODP (MANUAL 1-2 ODP / EXCEL MASSAL) */}
      {showBulkModal && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
          <div className="absolute inset-0 bg-slate-950/70" onClick={() => { if (!isUploading && !isUploadSuccess) { setUploadDuplicateError(null); setShowBulkModal(false); } }}></div>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl xl:max-w-5xl flex flex-col relative z-10 animate-modal max-h-[92vh] overflow-hidden border border-slate-100">

            {/* OVERLAY SUKSES */}
            {isUploadSuccess && (
              <div className="absolute inset-0 bg-emerald-600 z-[100] flex flex-col items-center justify-center animate-fade text-white">
                <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-2xl mb-4 animate-bounce">
                  <Icon name="check" size={40} className="text-emerald-600" />
                </div>
                <h3 className="text-xl font-black mb-1">Berhasil Disimpan!</h3>
                <p className="text-emerald-100 font-medium">Data {uploadedCount || parsedExcelData.length} ODP telah ditambahkan.</p>
              </div>
            )}

            {/* HEADER MODAL */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-2xl shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-inner shrink-0">
                  <Icon name="plus-circle" size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-black text-slate-800">Tambah / Upload Data ODP</h2>
                    {(manageStationFilter || selectedStation) && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                        <Icon name="map-pin" size={11} />
                        Stasiun: {manageStationFilter || selectedStation}
                      </span>
                    )}
                    {manageTahapFilter && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-200 flex items-center gap-1">
                        <Icon name="tag" size={11} />
                        Tahap: {manageTahapFilter}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-medium">Tambah 1 atau 2 ODP secara langsung, atau upload massal file Excel</p>
                </div>
              </div>
              <button
                onClick={() => { if (!isUploading) { setUploadDuplicateError(null); setShowBulkModal(false); } }}
                className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
              >
                <Icon name="x" size={20} />
              </button>
            </div>

            {/* TAB SELECTOR */}
            <div className="flex border-b border-slate-200 bg-slate-100/70 px-4 sm:px-6 pt-2.5 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => { setUploadDuplicateError(null); setAddOdpTab('manual'); }}
                className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-t-xl transition-all flex items-center gap-2 border-t border-x cursor-pointer ${addOdpTab === 'manual'
                  ? 'bg-white text-emerald-700 border-slate-200 -mb-[1px] shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-700 border-transparent hover:bg-white/50'
                  }`}
              >
                <Icon name="edit-3" size={15} className={addOdpTab === 'manual' ? 'text-emerald-600' : 'text-slate-400'} />
                <span>Input Manual (1 - 2 ODP)</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
                  Cepat
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setUploadDuplicateError(null); setAddOdpTab('excel'); }}
                className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-t-xl transition-all flex items-center gap-2 border-t border-x cursor-pointer ${addOdpTab === 'excel'
                  ? 'bg-white text-emerald-700 border-slate-200 -mb-[1px] shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-700 border-transparent hover:bg-white/50'
                  }`}
              >
                <Icon name="file-spreadsheet" size={15} className={addOdpTab === 'excel' ? 'text-emerald-600' : 'text-slate-400'} />
                <span>Upload File Excel (Massal)</span>
              </button>
            </div>

            {/* CONTENT BODY */}
            <div className="p-4 sm:p-5 flex-1 overflow-y-auto min-h-0">
              {uploadDuplicateError && uploadDuplicateError.data && (
                <div className="mb-4 bg-rose-50 border border-rose-200 rounded-xl p-4 shadow-sm animate-fade">
                  <div className="flex items-start gap-3">
                    <div className="bg-rose-100 p-2 rounded-lg text-rose-600 shrink-0 mt-0.5">
                      <Icon name="alert-circle" size={20} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold text-rose-700 mb-1">
                        {uploadDuplicateError.type === 'file'
                          ? `Upload Dibatalkan! Ada ${uploadDuplicateError.data.length} ODP Ditulis Ganda`
                          : `Perhatian! Ada ${uploadDuplicateError.data.length} ODP Sudah Terdaftar`}
                      </h4>
                      <p className="text-xs text-rose-600 mb-2 leading-relaxed">
                        {uploadDuplicateError.type === 'file'
                          ? "Kode ODP di bawah ini ditulis ganda di dalam file Excel Anda. Mohon hapus/perbaiki dari input Anda."
                          : "Kode ODP di bawah ini sudah terdaftar di sistem (database). Yakin ingin mereplace dengan data ini?"}
                      </p>
                      <div className={`bg-white/60 rounded border border-rose-100 p-2 text-xs font-mono text-rose-700 max-h-32 overflow-y-auto ${uploadDuplicateError.type === 'db' ? 'mb-3' : ''}`}>
                        {uploadDuplicateError.data.map((k, i) => (
                          <div key={i} className="py-0.5 border-b border-rose-100/50 last:border-0">{k}</div>
                        ))}
                      </div>
                      {uploadDuplicateError.type === 'db' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const p = uploadDuplicateError.payload;
                              setUploadDuplicateError(null);
                              handleUploadPayload(p, true);
                            }}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                          >
                            Ya, Replace Data
                          </button>
                        </div>
                      )}
                    </div>
                    <button type="button" onClick={() => setUploadDuplicateError(null)} className="text-rose-400 hover:text-rose-600 bg-white/50 hover:bg-white rounded-lg p-1 transition-colors cursor-pointer shrink-0">
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                </div>
              )}
              {addOdpTab === 'manual' ? (
                <div className="space-y-4">
                  {/* PENGATURAN STASIUN & TAHAP */}
                  <div className="bg-slate-50/80 border border-slate-200 p-3.5 sm:p-4 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Pilih Stasiun */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                        <Icon name="map-pin" size={13} className="text-blue-600" />
                        <span>Stasiun Tujuan <span className="text-rose-500">*</span></span>
                      </label>
                      <select
                        value={manualStation}
                        onChange={(e) => {
                          setManualStation(e.target.value);
                          setManualTahap('');
                          setIsManualNewTahap(false);
                        }}
                        className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                      >
                        <option value="" disabled>-- Pilih Stasiun --</option>
                        {uniqueStations.map(st => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>

                    {/* Pilih Tahap Pembangunan (Terkunci dari PO Release) */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                          <Icon name="tag" size={13} className="text-purple-600" />
                          <span>Tahap Pembangunan <span className="text-rose-500">*</span></span>
                        </label>
                        <span className="text-[10px] text-purple-600 font-semibold flex items-center gap-1">
                          <Icon name="lock" size={10} /> Terkunci PO Release
                        </span>
                      </div>
                      <select
                        value={manualTahap}
                        onChange={(e) => setManualTahap(e.target.value)}
                        className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                      >
                        <option value="" disabled>-- Pilih Tahap Pembangunan (PO Release) --</option>
                        {manualAvailableTahaps.map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      {manualAvailableTahaps.length === 0 && (
                        <p className="text-[10px] text-amber-600 mt-1 italic">
                          Belum ada data PO Release untuk stasiun ini. Silakan input data PO terlebih dahulu.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* PETUNJUK CEPAT */}
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs">
                    <Icon name="info" size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                    <div>
                      <span className="font-bold">Tips Cepat:</span> Ketik <strong>Kode ODP</strong> (misal: <code className="bg-emerald-100 px-1 py-0.5 rounded text-emerald-900 font-mono">W4_BBG_CJ_DJA_001_L1</code>), Kode ODC akan otomatis dibuatkan. Anda juga bisa langsung <strong>paste</strong> koordinat dari Google Maps (misal: <code className="bg-emerald-100 px-1 py-0.5 rounded text-emerald-900 font-mono">-7.03747, 110.55322</code>) ke kolom Latitude, dan kolom Longitude akan otomatis terisi!
                    </div>
                  </div>

                  {/* TABEL BARIS INPUT ODP */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs min-w-[720px]">
                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 w-10 text-center">#</th>
                            <th className="py-2.5 px-3 min-w-[210px]">
                              Kode ODP <span className="text-rose-500">*</span>
                            </th>
                            <th className="py-2.5 px-3 min-w-[170px]">
                              Kode ODC
                            </th>
                            <th className="py-2.5 px-3 w-24">
                              Port
                            </th>
                            <th className="py-2.5 px-3 min-w-[140px]">
                              Latitude <span className="text-rose-500">*</span>
                            </th>
                            <th className="py-2.5 px-3 min-w-[140px]">
                              Longitude <span className="text-rose-500">*</span>
                            </th>
                            <th className="py-2.5 px-3 w-12 text-center">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {manualOdpRows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-2.5 px-3 text-center font-bold text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  value={row.kodeOdp}
                                  onChange={(e) => handleKodeOdpChange(idx, e.target.value)}
                                  placeholder="misal: W4_BBG_CJ_DJA_001_L1"
                                  className="w-full text-xs font-mono font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  value={row.kodeOdc}
                                  onChange={(e) => handleKodeOdcChange(idx, e.target.value)}
                                  placeholder="Otomatis dari ODP"
                                  className="w-full text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <select
                                  value={row.kapasitas}
                                  onChange={(e) => {
                                    const val = parseInt(e.target.value) || 8;
                                    setManualOdpRows(prev => {
                                      const next = [...prev];
                                      next[idx] = { ...next[idx], kapasitas: val };
                                      return next;
                                    });
                                  }}
                                  className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm cursor-pointer"
                                >
                                  <option value={8}>8 Port</option>
                                  <option value={16}>16 Port</option>
                                  <option value={24}>24 Port</option>
                                  <option value={4}>4 Port</option>
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  value={row.latitude}
                                  onChange={(e) => handleLatChange(idx, e.target.value)}
                                  placeholder="-7.0374718"
                                  className="w-full text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  value={row.longitude}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualOdpRows(prev => {
                                      const next = [...prev];
                                      next[idx] = { ...next[idx], longitude: val };
                                      return next;
                                    });
                                  }}
                                  placeholder="110.5527693"
                                  className="w-full text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm"
                                />
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveManualRow(idx)}
                                  disabled={manualOdpRows.length <= 1}
                                  className={`p-1.5 rounded-lg transition-colors ${manualOdpRows.length <= 1
                                    ? 'text-slate-300 cursor-not-allowed'
                                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer'
                                    }`}
                                  title={manualOdpRows.length <= 1 ? 'Minimal 1 baris ODP' : 'Hapus baris ini'}
                                >
                                  <Icon name="trash-2" size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* FOOTER TABEL: TOMBOL TAMBAH BARIS */}
                    <div className="p-3 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleAddManualRow}
                        className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-300 hover:border-emerald-400 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                      >
                        <Icon name="plus" size={14} />
                        <span>+ Tambah Baris ODP (ODP ke-{manualOdpRows.length + 1})</span>
                      </button>
                      <span className="text-xs font-medium text-slate-500">
                        Total: <strong className="text-slate-800">{manualOdpRows.length} ODP</strong> di form
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* TAB EXCEL UPLOAD */
                !parsedExcelData || parsedExcelData.length === 0 ? (
                  <div className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-2xl p-10 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                    <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                      <Icon name="file-spreadsheet" size={32} />
                    </div>
                    <h3 className="text-lg font-bold text-slate-700 mb-1">Pilih File Excel (SUMMARY ODP)</h3>
                    <p className="text-sm text-slate-500 mb-6 text-center max-w-sm">Upload file berformat .xlsx yang berisi tabel "SUMMARY ODP ASSET". Data akan otomatis terdeteksi.</p>
                    <button className="px-6 py-2.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-600 hover:text-emerald-600 hover:border-emerald-200 transition-all">Browse File</button>
                    <input
                      type="file"
                      accept=".xlsx, .xls"
                      className="hidden"
                      ref={fileInputRef}
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = (evt) => {
                          try {
                            const dataBuffer = evt.target.result;
                            const wb = XLSX.read(dataBuffer, { type: 'array' });
                            const wsname = wb.SheetNames[0];
                            const ws = wb.Sheets[wsname];
                            // header: 1 returns 2D array
                            const data = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });

                            // Kunci nama stasiun dari filter Kelola Data ODP
                            const targetStation = manageStationFilter || selectedStation;
                            let stationName = targetStation;
                            // Coba cari nama stasiun secara dinamis di 10 baris pertama hanya jika manageStationFilter kosong
                            if (!manageStationFilter) {
                              for (let i = 0; i < 10 && i < data.length; i++) {
                                const row = data[i];
                                if (!row) continue;
                                for (let c = 0; c < row.length; c++) {
                                  if (String(row[c]).toLowerCase().includes('nama stasiun')) {
                                    // Ambil nilai pertama di sebelah kanan yang BUKAN titik dua (:) atau kosong
                                    for (let k = c + 1; k < row.length; k++) {
                                      let val = String(row[k] || '').trim();
                                      if (val && val !== ':') {
                                        stationName = val;
                                        break;
                                      }
                                    }
                                  }
                                }
                              }

                              // Bersihkan nama stasiun dari karakter ":", "Stasiun ", dsb
                              if (stationName) {
                                stationName = stationName
                                  .replace(/^[:\s-]+/, '')
                                  .replace(/^stasiun\s+/i, '')
                                  .trim();
                                stationName = toProperCase(stationName);
                              }
                              if (!stationName) {
                                stationName = selectedStation;
                              }
                            }

                            // Cari baris header tabel secara dinamis
                            let headerRowIdx = -1;
                            let colIdx = { odp: -1, port: -1, lat: -1, lng: -1, keterangan: -1 };

                            for (let i = 0; i < 20 && i < data.length; i++) {
                              const row = data[i];
                              if (!row) continue;

                              for (let c = 0; c < row.length; c++) {
                                const val = String(row[c] || '').toLowerCase().trim();
                                if (val === 'odp' || val.includes('label odp')) colIdx.odp = c;
                                if (val.includes('port') || val.includes('kapasitas')) colIdx.port = c;
                                if (val.includes('lat')) colIdx.lat = c;
                                if (val.includes('long') || val.includes('lng')) colIdx.lng = c;
                                if (val.includes('keterangan') || val.includes('tahap')) colIdx.keterangan = c;
                              }

                              if (colIdx.odp !== -1) {
                                headerRowIdx = i;
                                break;
                              }
                            }

                            if (headerRowIdx === -1) {
                              throw new Error("Tidak dapat menemukan kolom 'ODP' di file Excel.");
                            }

                            const newPayload = [];
                            for (let i = headerRowIdx + 1; i < data.length; i++) {
                              const row = data[i];
                              if (!row) continue;

                              const rawOdpName = String(row[colIdx.odp] || '').trim();
                              if (!rawOdpName || rawOdpName === '' || rawOdpName.toLowerCase() === 'jumlah') continue;

                              // Normalisasi kode ODP (misal _96_L1 -> _096_L1)
                              const odpName = cleanOdpStr(rawOdpName);
                              const kapasitas = parseInt(row[colIdx.port]) || 8;
                              let val1 = parseFloat(row[colIdx.lat]);
                              let val2 = parseFloat(row[colIdx.lng]);

                              let lat = 0, lng = 0;
                              if (val1 < 0 && val2 > 0) {
                                lat = val1; lng = val2;
                              } else if (val2 < 0 && val1 > 0) {
                                lat = val2; lng = val1;
                              } else {
                                lat = val1; lng = val2;
                              }

                              let kodeOdc = odpName;
                              if (odpName.includes('_L')) {
                                kodeOdc = odpName.substring(0, odpName.lastIndexOf('_L'));
                              }

                              let tahap = manageTahapFilter || "";
                              if (!tahap && colIdx.keterangan !== -1) {
                                tahap = String(row[colIdx.keterangan] || "").trim();
                              }

                              newPayload.push({
                                label: odpName,
                                latitude: String(lat),
                                longitude: String(lng),
                                port_terpakai: 0,
                                tahap_pembangunan: tahap, // Akan dikunci/ditimpa oleh input user
                                kapasitas: kapasitas,
                                kode_odp: odpName,
                                kode_odc: kodeOdc,
                                stasiun: stationName
                              });
                            }

                            if (newPayload.length === 0) {
                              setSyncToast({ show: true, type: 'error', message: 'File Excel terbaca, tapi tidak ada data ODP di bawah tabel header.' });
                              setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
                            } else {
                              setUploadDuplicateError(null);
                              setParsedExcelData(newPayload);
                              setInputTahap(manageTahapFilter || '');
                              setIsNewTahap(false);
                            }

                          } catch (err) {
                            setSyncToast({ show: true, type: 'error', message: 'Gagal membaca file Excel: ' + err.message });
                            setTimeout(() => setSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
                            console.error(err);
                          }
                        };
                        reader.readAsArrayBuffer(file);
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col h-full">
                    <div className="flex justify-between items-center mb-4">
                      <div className="flex items-center gap-3">
                        <div className="text-sm font-bold text-slate-700 bg-emerald-50 text-emerald-700 px-3 py-1.5 rounded-lg border border-emerald-100 shadow-sm shrink-0">
                          {parsedExcelData.length} ODP Ditemukan
                        </div>
                        <div className="flex items-center gap-2 relative z-10">
                          <span className="text-sm font-bold text-slate-600">Tahap Pembangunan <span className="text-rose-500">*</span></span>
                          {manageTahapFilter ? (
                            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-50 border border-purple-200 rounded-lg text-sm font-bold text-purple-700 shadow-sm">
                              <Icon name="lock" size={14} className="text-purple-600" />
                              <span>{manageTahapFilter}</span>
                              <span className="text-[10px] font-normal text-purple-500 ml-1">(Terkunci dari filter modal)</span>
                            </div>
                          ) : (
                            <select
                              value={inputTahap}
                              onChange={(e) => setInputTahap(e.target.value)}
                              className="text-sm px-3 py-1.5 w-64 border border-slate-300 bg-white text-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm transition-colors cursor-pointer"
                            >
                              <option value="" disabled hidden>-- Pilih Tahap (PO Release) --</option>
                              {allTahapList && allTahapList.map(t => (
                                <option key={t} value={t} className="text-slate-700">{t}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                      <button onClick={() => { setUploadDuplicateError(null); setParsedExcelData([]); setInputTahap(manageTahapFilter || ''); setIsNewTahap(false); if (fileInputRef.current) fileInputRef.current.value = ''; }} className="text-sm font-bold text-rose-500 hover:text-rose-600 px-3 py-1.5 hover:bg-rose-50 rounded-lg transition-colors">
                        Ganti File
                      </button>
                    </div>
                    <div className="border border-slate-200 rounded-xl overflow-hidden overflow-y-auto max-h-64 shadow-sm bg-slate-50 relative">
                      <table className="w-full text-left text-[11px] text-slate-600">
                        <thead className="bg-slate-100 text-slate-500 sticky top-0 uppercase font-bold">
                          <tr>
                            <th className="p-3 border-b border-slate-200">ODP</th>
                            <th className="p-3 border-b border-slate-200">ODC</th>
                            <th className="p-3 border-b border-slate-200">Kapasitas</th>
                            <th className="p-3 border-b border-slate-200">Koordinat</th>
                            <th className="p-3 border-b border-slate-200">Stasiun</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-medium">
                          {parsedExcelData.slice(0, 50).map((r, i) => (
                            <tr key={i} className="hover:bg-emerald-50">
                              <td className="p-3 font-bold text-slate-800">{r.label}</td>
                              <td className="p-3">{r.kode_odc}</td>
                              <td className="p-3">{r.kapasitas}</td>
                              <td className="p-3">{r.latitude}, {r.longitude}</td>
                              <td className="p-3">{r.stasiun}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {parsedExcelData.length > 50 && (
                        <div className="p-3 text-center text-xs font-bold text-slate-400 bg-slate-100 border-t border-slate-200">
                          ... dan {parsedExcelData.length - 50} baris lainnya disembunyikan untuk preview.
                        </div>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>

            {/* FOOTER MODAL */}
            <div className="p-4 sm:p-5 border-t border-slate-100 bg-white rounded-b-2xl flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-500">
                {addOdpTab === 'manual' ? (
                  <span>
                    Stasiun: <strong className="text-slate-700">{manualStation || '-'}</strong> | Tahap: <strong className="text-slate-700">{(isManualNewTahap ? manualNewTahapInput : manualTahap) || '-'}</strong>
                  </span>
                ) : (
                  <span>
                    {parsedExcelData.length > 0 ? `${parsedExcelData.length} ODP siap diunggah` : 'Format file: .xlsx (SUMMARY ODP)'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setUploadDuplicateError(null);
                    setShowBulkModal(false);
                    setParsedExcelData([]);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                    setInputTahap(manageTahapFilter || '');
                    setIsNewTahap(false);
                  }}
                  disabled={isUploading}
                  className="px-4 py-2 text-xs sm:text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (addOdpTab === 'manual') {
                      await handleSubmitManualOdp();
                    } else {
                      await handleSubmitExcelOdp();
                    }
                  }}
                  disabled={isUploading || isSaveDisabled}
                  className={`px-5 py-2 text-xs sm:text-sm font-bold text-white rounded-xl shadow-md transition-all flex items-center gap-2 ${isSaveDisabled ? 'bg-slate-300 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer active:scale-95'
                    }`}
                >
                  {isUploading ? (
                    <><Icon name="loader" size={16} className="animate-spin" /> Memproses...</>
                  ) : (
                    <><Icon name="save" size={16} /> Simpan {addOdpTab === 'manual' ? `${manualOdpRows.filter(r => r.kodeOdp.trim()).length || 1} ODP` : 'Data'} ke Database</>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
        , document.body)}

      {/* TOAST NOTIFICATION PREMIUM */}
      {syncToast.show && ReactDOM.createPortal(
        <div className={`fixed top-6 left-1/2 transform -translate-x-1/2 z-[99999] bg-white border rounded-full shadow-2xl px-5 py-3 flex items-center gap-3 animate-dropdown transition-all ${syncToast.type === 'syncing' ? 'border-blue-200' :
          syncToast.type === 'success' ? 'border-emerald-200' : 'border-rose-200'
          }`}>
          <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${syncToast.type === 'syncing' ? 'bg-blue-500' :
            syncToast.type === 'success' ? 'bg-emerald-500' : 'bg-rose-500'
            }`}>
            <Icon name={
              syncToast.type === 'syncing' ? "refresh-cw" :
                syncToast.type === 'success' ? "check" : "alert-circle"
            } className={`text-white ${syncToast.type === 'syncing' ? 'animate-spin' : ''}`} size={14} />
          </div>
          <span className="text-sm font-bold text-slate-700">{syncToast.message}</span>
        </div>,
        document.body
      )}

      {/* CONFLICT MODAL */}
      {conflictModalData && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[110] bg-slate-950/70 flex items-center justify-center p-3 sm:p-4 animate-fade">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-scale-up border border-slate-100">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-amber-100 flex items-center justify-between bg-amber-50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                  <Icon name="alert-triangle" size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-800 truncate">Kode ODP Sudah Terdaftar</h3>
                  <p className="text-xs text-amber-700 mt-0.5">Ditemukan <strong className="text-amber-800">{conflictModalData.duplicatesCount} ODP</strong> dengan kode yang sudah ada di sistem.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConflictModalData(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition-colors cursor-pointer"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 text-xs sm:text-sm text-slate-600 space-y-3.5">
              <p className="text-slate-600 leading-relaxed">
                Terdapat <strong>{conflictModalData.duplicatesCount} ODP</strong> yang diunggah memiliki kode yang sama dengan data di database. Mau di-<strong>replace (timpa)</strong> atau di-<strong>skip (lewati)</strong>?
              </p>

              {/* Daftar Kode ODP Bentrok */}
              {conflictModalData.duplicatesList && conflictModalData.duplicatesList.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 max-h-28 overflow-y-auto font-mono text-[11px] text-slate-700">
                  {conflictModalData.duplicatesList.slice(0, 50).map((k, i) => (
                    <div key={i} className="py-0.5 border-b border-slate-200/50 last:border-0 truncate">
                      • {k}
                    </div>
                  ))}
                  {conflictModalData.duplicatesList.length > 50 && (
                    <div className="text-[10px] text-slate-400 italic pt-1">
                      ...dan {conflictModalData.duplicatesList.length - 50} ODP lainnya.
                    </div>
                  )}
                </div>
              )}

              {/* Pilihan Aksi: Replace vs Skip */}
              <div className="flex flex-col gap-2.5 pt-1">
                {/* Opsi 1: Replace */}
                <button
                  type="button"
                  onClick={async () => {
                    const payload = conflictModalData.finalPayload;
                    setConflictModalData(null);
                    await handleUploadPayload(payload, true);
                  }}
                  disabled={isUploading}
                  className="w-full text-left p-3 rounded-xl border border-rose-200 hover:border-rose-400 hover:bg-rose-50/70 transition-all flex items-start gap-3 group disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <div className="mt-0.5 p-2 rounded-lg bg-rose-100 text-rose-600 group-hover:scale-110 transition-transform shrink-0">
                    <Icon name="copy" size={16} />
                  </div>
                  <div>
                    <strong className="block text-rose-700 font-bold text-xs sm:text-sm">Replace / Timpa Semua Data yang Sama</strong>
                    <span className="text-[11px] text-slate-500 leading-tight block mt-0.5">
                      Data ODP yang sudah ada di database akan diperbarui (koordinat, kapasitas, tahap) dengan data baru dari file ini.
                    </span>
                  </div>
                </button>

                {/* Opsi 2: Skip */}
                <button
                  type="button"
                  onClick={async () => {
                    const payload = conflictModalData.newItems;
                    setConflictModalData(null);
                    if (!payload || payload.length === 0) {
                      setSyncToast({ show: true, type: 'info', message: 'Semua data ODP sudah ada di database (semua dilewati, tidak ada data baru).' });
                      setTimeout(() => setSyncToast({ show: false, type: '', message: '' }), 4000);
                      return;
                    }
                    await handleUploadPayload(payload, true);
                  }}
                  disabled={isUploading}
                  className="w-full text-left p-3 rounded-xl border border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/70 transition-all flex items-start gap-3 group disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <div className="mt-0.5 p-2 rounded-lg bg-emerald-100 text-emerald-600 group-hover:scale-110 transition-transform shrink-0">
                    <Icon name="fast-forward" size={16} />
                  </div>
                  <div>
                    <strong className="block text-emerald-700 font-bold text-xs sm:text-sm">Skip / Lewati Data yang Sama</strong>
                    <span className="text-[11px] text-slate-500 leading-tight block mt-0.5">
                      Abaikan {conflictModalData.duplicatesCount} ODP yang sudah ada, hanya simpan {conflictModalData.newItems?.length || 0} ODP yang benar-benar baru.
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Footer */}
            <div className="p-3.5 sm:p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setConflictModalData(null)}
                className="px-4 py-2 text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL KELOLA ODP */}
      <MobileBottomSheet
        isOpen={showManageOdpModal}
        onClose={() => {
          setShowManageOdpModal(false);
          setIsManageSelectMode(false);
          setSelectedManageOdpIds([]);
        }}
        maxWidthClass="max-w-6xl xl:max-w-7xl"
        desktopMaxHeightClass="sm:max-h-[92vh]"
        borderClass="border-slate-100"
        zIndexClass="z-[95]"
      >
            {/* HEADER MODAL */}
            <div className="px-4 py-3 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-100 text-[#1e3a8a] flex items-center justify-center shadow-inner shrink-0">
                  <Icon name="sliders" size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-lg font-black text-slate-800 truncate">Kelola Data ODP</h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200 whitespace-nowrap">
                      {filteredManageOdps.length} ODP
                    </span>
                  </div>
                  <p className="hidden sm:block text-xs text-slate-500 font-medium">Filter, cari, edit data koordinat/tahap, atau hapus ODP stasiun</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowManageOdpModal(false);
                  setIsManageSelectMode(false);
                  setSelectedManageOdpIds([]);
                }}
                className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer shrink-0"
              >
                <Icon name="x" size={20} />
              </button>
            </div>

            {/* Scrollable Body di Mobile, Split Fixed+Scroll di Desktop */}
            <div className="flex-1 min-h-0 overflow-y-auto sm:overflow-hidden sm:flex sm:flex-col custom-scrollbar">
            {/* TOOLBAR FILTER & AKSI */}
            <div className="p-3 sm:p-3.5 border-b border-slate-100 bg-white flex flex-col xl:flex-row gap-2.5 items-stretch xl:items-center justify-between shrink-0">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  {/* Filter Stasiun */}
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 shadow-sm min-w-0">
                    <Icon name="map-pin" size={13} className="text-slate-400 shrink-0" />
                    <select
                      value={manageStationFilter}
                      onChange={(e) => {
                        setManageStationFilter(e.target.value);
                        setManageTahapFilter('');
                        setManagePage(1);
                      }}
                      className="w-full text-xs font-bold text-slate-700 bg-transparent focus:outline-none cursor-pointer sm:max-w-[130px] truncate"
                    >
                      <option value="">Semua Stasiun</option>
                      {uniqueStations.map(st => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  {/* Filter Tahap Pembangunan */}
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 shadow-sm min-w-0">
                    <Icon name="tag" size={13} className="text-slate-400 shrink-0" />
                    <select
                      value={manageTahapFilter}
                      onChange={(e) => {
                        setManageTahapFilter(e.target.value);
                        setManagePage(1);
                      }}
                      className="w-full text-xs font-bold text-slate-700 bg-transparent focus:outline-none cursor-pointer sm:max-w-[170px] truncate"
                    >
                      <option value="">Semua Tahap</option>
                      {allTahapList.map(t => {
                        const norm = normalizeTahapStr(t);
                        const cnt = odpCountByTahapInStation[norm] || 0;
                        return (
                          <option key={t} value={t}>
                            {t} ({cnt} ODP)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                {/* Search Box */}
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 flex-1 min-w-0 shadow-sm focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500 transition-all">
                  <Icon name="search" size={13} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={manageSearch}
                    onChange={(e) => {
                      setManageSearch(e.target.value);
                      setManagePage(1);
                    }}
                    placeholder="Cari ODP, ODC, atau Stasiun..."
                    className="w-full text-xs bg-transparent text-slate-700 placeholder:text-slate-400 focus:outline-none font-medium"
                  />
                  {manageSearch && (
                    <button onClick={() => { setManageSearch(''); setManagePage(1); }} className="text-slate-400 hover:text-slate-600">
                      <Icon name="x" size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Tombol Aksi Toolbar */}
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleSyncPortsFromPelanggan}
                  disabled={isSyncingPorts || filteredManageOdps.length === 0}
                  className={`px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-[11px] sm:text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${isSyncingPorts || filteredManageOdps.length === 0 ? 'opacity-70 cursor-not-allowed' : ''}`}
                  title={filteredManageOdps.length > 0 ? `Sinkronkan keterisian port untuk ${filteredManageOdps.length} ODP terpilih dari data pelanggan riil` : 'Tidak ada ODP sesuai filter'}
                >
                  <Icon name="refresh-cw" size={13} className={isSyncingPorts ? 'animate-spin text-blue-600' : 'text-blue-600'} />
                  <span>Sinkronkan Port</span>
                </button>
                <button
                  onClick={() => {
                    setMassUpdateNewTahap(manageTahapFilter || '');
                    setShowMassUpdateTahapModal(true);
                  }}
                  disabled={isMassUpdatingTahap || filteredManageOdps.length === 0}
                  className={`px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] sm:text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${isMassUpdatingTahap || filteredManageOdps.length === 0 ? 'opacity-70 cursor-not-allowed' : ''}`}
                  title={filteredManageOdps.length > 0 ? `Ubah Tahap Pembangunan untuk ${filteredManageOdps.length} ODP terpilih` : 'Tidak ada ODP sesuai filter'}
                >
                  <Icon name="tag" size={13} className={isMassUpdatingTahap ? 'animate-pulse text-amber-600' : 'text-amber-600'} />
                  <span>{isMassUpdatingTahap ? 'Memproses...' : 'Ubah Tahap'}</span>
                </button>
                {!isManageSelectMode ? (
                  <button
                    onClick={() => {
                      setIsManageSelectMode(true);
                      setSelectedManageOdpIds([]);
                    }}
                    disabled={isMassDeleting || filteredManageOdps.length === 0}
                    className={`px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] sm:text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${isMassDeleting || filteredManageOdps.length === 0 ? 'opacity-70 cursor-not-allowed' : ''}`}
                    title={filteredManageOdps.length > 0 ? "Pilih ODP untuk dihapus massal" : "Tidak ada ODP sesuai filter"}
                  >
                    <Icon name="trash-2" size={13} className="text-rose-600" />
                    <span>Hapus Massal</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        if (selectedManageOdpIds.length === 0) return;
                        setShowMassDeleteModal(true);
                      }}
                      disabled={isMassDeleting || selectedManageOdpIds.length === 0}
                      className={`flex-1 px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] sm:text-xs font-bold shadow-sm flex items-center justify-center gap-1 transition-all cursor-pointer active:scale-95 shrink-0 ${selectedManageOdpIds.length === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
                      title={selectedManageOdpIds.length > 0 ? `Hapus ${selectedManageOdpIds.length} ODP yang dicentang` : 'Centang ODP yang ingin dihapus terlebih dahulu'}
                    >
                      <Icon name="trash-2" size={13} className="text-white" />
                      <span>Hapus ({selectedManageOdpIds.length})</span>
                    </button>
                    <button
                      onClick={() => {
                        setIsManageSelectMode(false);
                        setSelectedManageOdpIds([]);
                      }}
                      className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer shrink-0"
                      title="Batalkan mode pilih"
                    >
                      <span>Batal</span>
                    </button>
                  </div>
                )}
                <button
                  onClick={() => {
                    const defaultSt = manageStationFilter || selectedStation || (uniqueStations.length > 0 ? uniqueStations[0] : '');
                    const defaultTh = manageTahapFilter || '';
                    setManualStation(defaultSt);
                    setManualTahap(defaultTh);
                    setIsManualNewTahap(false);
                    setManualNewTahapInput('');
                    setManualOdpRows([
                      { kodeOdp: '', kodeOdc: '', kapasitas: 8, latitude: '', longitude: '', isOdcCustom: false }
                    ]);
                    setUploadDuplicateError(null);
                    setAddOdpTab('manual');
                    setInputTahap(defaultTh);
                    setIsNewTahap(false);
                    setParsedExcelData([]);
                    setShowBulkModal(true);
                  }}
                  className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] sm:text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                >
                  <Icon name="upload-cloud" size={13} className="text-emerald-700" />
                  <span className="hidden sm:inline">+ Tambah / Upload ODP</span>
                  <span className="sm:hidden">Tambah ODP</span>
                </button>
              </div>
            </div>

            {/* BANNER SELEKSI HAPUS MASSAL */}
            {isManageSelectMode && (
              <div className="px-4 py-2 bg-rose-50 border-b border-rose-200/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 animate-fade">
                <div className="flex items-center gap-2 text-rose-900 font-semibold">
                  <Icon name="check-square" size={15} className="text-rose-600 shrink-0" />
                  <span>
                    Centang ODP yang ingin dihapus: <strong className="text-rose-700 font-black">{selectedManageOdpIds.length}</strong> dari {filteredManageOdps.length} ODP terpilih
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {selectedManageOdpIds.length < filteredManageOdps.length ? (
                    <button
                      type="button"
                      onClick={() => setSelectedManageOdpIds(filteredManageOdps.map(o => o.id))}
                      className="px-2.5 py-1 bg-white hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 rounded-lg text-[11px] transition-colors cursor-pointer"
                    >
                      Pilih Semua ({filteredManageOdps.length} ODP)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedManageOdpIds([])}
                      className="px-2.5 py-1 bg-white hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 rounded-lg text-[11px] transition-colors cursor-pointer"
                    >
                      Batalkan Semua
                    </button>
                  )}
                  {selectedManageOdpIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedManageOdpIds([])}
                      className="px-2 py-1 text-slate-500 hover:text-slate-800 text-[11px] font-semibold cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TABEL DAFTAR ODP */}
            <div className="sm:flex-1 sm:overflow-y-auto p-3 sm:p-4 bg-slate-50/50 sm:min-h-0">
              {/* Mobile Card List */}
              <div className="sm:hidden space-y-2">
                {paginatedManageOdps.length === 0 ? (
                  <div className="py-10 px-4 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                    <Icon name="search-x" size={28} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-xs font-bold text-slate-700">
                      {manageTahapFilter ? `Belum Ada Data ODP untuk "${manageTahapFilter}"` : 'Tidak Ada Data ODP yang Sesuai'}
                    </p>
                  </div>
                ) : (
                  paginatedManageOdps.map((odp, idx) => {
                    const rowNum = (managePage - 1) * MANAGE_ITEMS_PER_PAGE + idx + 1;
                    const odpKey = cleanOdpStr(odp.kodeOdp || odp.label || odp.kode_odp);
                    const countFromCust = odpWithCustomersSet?.has(odpKey)
                      ? (customerCountByOdp[odpKey] || 0)
                      : customerCountByOdp[odpKey];
                    const terpakai = countFromCust !== undefined ? countFromCust : (Number(odp.portTerpakai ?? odp.port_terpakai) || 0);
                    const kapasitas = Number(odp.kapasitas) || 8;
                    const pct = kapasitas > 0 ? (terpakai / kapasitas) * 100 : 0;
                    const hasCoords = odp.latitude && odp.longitude && odp.latitude !== '0' && odp.longitude !== '0';
                    const isSelected = selectedManageOdpIds.includes(odp.id);

                    return (
                      <div
                        key={odp.id || odp.kodeOdp || idx}
                        onClick={() => {
                          if (isManageSelectMode) {
                            setSelectedManageOdpIds(prev =>
                              prev.includes(odp.id) ? prev.filter(id => id !== odp.id) : [...prev, odp.id]
                            );
                          }
                        }}
                        className={`p-3 rounded-xl border bg-white shadow-2xs space-y-2 ${isManageSelectMode && isSelected ? 'border-rose-300 bg-rose-50/50' : 'border-slate-200/80'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {isManageSelectMode && (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {
                                  setSelectedManageOdpIds(prev =>
                                    prev.includes(odp.id) ? prev.filter(id => id !== odp.id) : [...prev, odp.id]
                                  );
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-4 h-4 mt-0.5 text-rose-600 rounded border-slate-300 accent-rose-600 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold text-slate-400">#{rowNum}</span>
                                <span className="font-mono font-bold text-xs text-slate-800 break-all">{odp.kodeOdp || odp.label}</span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200/60">
                                  {toProperCase(odp.stasiun || '-')}
                                </span>
                                {(odp.tahap || odp.tahap_pembangunan) && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600">
                                    {odp.tahap || odp.tahap_pembangunan}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => handleOpenEdit(odp)}
                              className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                              title="Edit ODP"
                            >
                              <Icon name="edit-3" size={13} />
                            </button>
                            <button
                              onClick={() => setDeletingOdp(odp)}
                              className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                              title="Hapus ODP"
                            >
                              <Icon name="trash-2" size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10px] pt-1.5 border-t border-slate-100 flex-wrap">
                          <span className="text-slate-500 font-mono truncate max-w-[160px]">
                            ODC: <strong className="text-slate-700">{odp.kodeOdc || odp.odc || '-'}</strong>
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`font-bold px-1.5 py-0.5 rounded ${pct >= 100 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                              Port: {terpakai}/{kapasitas}
                            </span>
                            {hasCoords && (
                              <a
                                href={`https://www.google.com/maps?q=${odp.latitude},${odp.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 font-bold inline-flex items-center gap-0.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Icon name="map-pin" size={10} /> Maps
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600 min-w-[850px]">
                  <thead className="bg-slate-100/80 text-slate-500 uppercase text-[10px] font-bold tracking-wider sticky top-0 z-10 border-b border-slate-200">
                    <tr>
                      {isManageSelectMode && (
                        <th className="py-3 px-3 text-center w-10 whitespace-nowrap bg-rose-50/80">
                          <input
                            type="checkbox"
                            checked={paginatedManageOdps.length > 0 && paginatedManageOdps.every(o => selectedManageOdpIds.includes(o.id))}
                            onChange={(e) => {
                              if (e.target.checked) {
                                const pageIds = paginatedManageOdps.map(o => o.id);
                                setSelectedManageOdpIds(prev => Array.from(new Set([...prev, ...pageIds])));
                              } else {
                                const pageIds = new Set(paginatedManageOdps.map(o => o.id));
                                setSelectedManageOdpIds(prev => prev.filter(id => !pageIds.has(id)));
                              }
                            }}
                            className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500 cursor-pointer accent-rose-600"
                            title="Centang semua ODP di halaman ini"
                          />
                        </th>
                      )}
                      <th className="py-3 px-3.5 text-center w-12 whitespace-nowrap">No</th>
                      <th
                        onClick={() => handleManageSort('kodeOdp')}
                        className="py-3 px-3.5 whitespace-nowrap cursor-pointer hover:bg-slate-200/80 transition-colors select-none group"
                        title="Klik untuk mengurutkan Kode ODP"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Kode ODP</span>
                          {manageSortKey === 'kodeOdp' ? (
                            manageSortOrder === 'asc' ? (
                              <Icon name="chevron-up" size={13} className="text-blue-600" />
                            ) : (
                              <Icon name="chevron-down" size={13} className="text-blue-600" />
                            )
                          ) : (
                            <Icon name="chevrons-up-down" size={13} className="text-slate-400 group-hover:text-slate-600" />
                          )}
                        </div>
                      </th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Stasiun</th>
                      <th
                        onClick={() => handleManageSort('kodeOdc')}
                        className="py-3 px-3.5 whitespace-nowrap cursor-pointer hover:bg-slate-200/80 transition-colors select-none group"
                        title="Klik untuk mengurutkan ODC"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>ODC</span>
                          {manageSortKey === 'kodeOdc' ? (
                            manageSortOrder === 'asc' ? (
                              <Icon name="chevron-up" size={13} className="text-blue-600" />
                            ) : (
                              <Icon name="chevron-down" size={13} className="text-blue-600" />
                            )
                          ) : (
                            <Icon name="chevrons-up-down" size={13} className="text-slate-400 group-hover:text-slate-600" />
                          )}
                        </div>
                      </th>
                      <th className="py-3 px-3.5 whitespace-nowrap min-w-[190px]">Tahap Pembangunan</th>
                      <th
                        onClick={() => handleManageSort('port')}
                        className="py-3 px-3.5 text-center whitespace-nowrap cursor-pointer hover:bg-slate-200/80 transition-colors select-none group"
                        title="Klik untuk mengurutkan Keterisian Port"
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span>Port</span>
                          {manageSortKey === 'port' ? (
                            manageSortOrder === 'asc' ? (
                              <Icon name="chevron-up" size={13} className="text-blue-600" />
                            ) : (
                              <Icon name="chevron-down" size={13} className="text-blue-600" />
                            )
                          ) : (
                            <Icon name="chevrons-up-down" size={13} className="text-slate-400 group-hover:text-slate-600" />
                          )}
                        </div>
                      </th>
                      <th className="py-3 px-3.5 whitespace-nowrap min-w-[160px]">Koordinat</th>
                      <th className="py-3 px-3.5 text-center w-24 whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {paginatedManageOdps.length === 0 ? (
                      <tr>
                        <td colSpan={isManageSelectMode ? 9 : 8} className="py-14 px-4 text-center">
                          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mx-auto mb-3 shadow-2xs">
                            <Icon name="inbox" size={28} />
                          </div>
                          <h4 className="font-extrabold text-sm sm:text-base text-slate-800">
                            {manageTahapFilter
                              ? `Belum Ada Data ODP untuk Tahap "${manageTahapFilter}"`
                              : 'Tidak Ada Data ODP yang Sesuai'}
                          </h4>
                          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
                            {manageTahapFilter
                              ? `Tahap pembangunan ini terdaftar pada sistem PO Release${manageStationFilter ? ` stasiun ${manageStationFilter}` : ''}, namun belum memiliki data ODP yang di-upload atau ditambahkan.`
                              : 'Coba sesuaikan kata kunci pencarian atau ganti filter stasiun/tahap pembangunan.'}
                          </p>
                          {manageTahapFilter && (
                            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const defaultSt = manageStationFilter || selectedStation || (uniqueStations.length > 0 ? uniqueStations[0] : '');
                                  setManualStation(defaultSt);
                                  setManualTahap(manageTahapFilter);
                                  setIsManualNewTahap(false);
                                  setManualNewTahapInput('');
                                  setManualOdpRows([
                                    { kodeOdp: '', kodeOdc: '', kapasitas: 8, latitude: '', longitude: '', isOdcCustom: false }
                                  ]);
                                  setUploadDuplicateError(null);
                                  setAddOdpTab('excel');
                                  setInputTahap(manageTahapFilter);
                                  setIsNewTahap(false);
                                  setParsedExcelData([]);
                                  setShowBulkModal(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer active:scale-95"
                              >
                                <Icon name="upload-cloud" size={14} />
                                <span>+ Upload Excel / Tambah ODP ({manageTahapFilter})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setManageTahapFilter('');
                                  setManagePage(1);
                                }}
                                className="inline-flex items-center gap-1 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                              >
                                <span>Tampilkan Semua Tahap</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ) : (
                      paginatedManageOdps.map((odp, idx) => {
                        const rowNum = (managePage - 1) * MANAGE_ITEMS_PER_PAGE + idx + 1;
                        const odpKey = cleanOdpStr(odp.kodeOdp || odp.label || odp.kode_odp);
                        const countFromCust = odpWithCustomersSet?.has(odpKey)
                          ? (customerCountByOdp[odpKey] || 0)
                          : customerCountByOdp[odpKey];
                        const terpakai = countFromCust !== undefined ? countFromCust : (Number(odp.portTerpakai ?? odp.port_terpakai) || 0);
                        const kapasitas = Number(odp.kapasitas) || 8;
                        const pct = kapasitas > 0 ? (terpakai / kapasitas) * 100 : 0;
                        const hasCoords = odp.latitude && odp.longitude && odp.latitude !== '0' && odp.longitude !== '0';
                        const isSelected = selectedManageOdpIds.includes(odp.id);

                        return (
                          <tr
                            key={odp.id || odp.kodeOdp || idx}
                            onClick={() => {
                              if (isManageSelectMode) {
                                setSelectedManageOdpIds(prev =>
                                  prev.includes(odp.id) ? prev.filter(id => id !== odp.id) : [...prev, odp.id]
                                );
                              }
                            }}
                            className={`transition-colors ${isManageSelectMode && isSelected
                              ? 'bg-rose-50/70 hover:bg-rose-100/60'
                              : 'hover:bg-slate-50/80'
                              } ${isManageSelectMode ? 'cursor-pointer select-none' : ''}`}
                          >
                            {isManageSelectMode && (
                              <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setSelectedManageOdpIds(prev =>
                                      checked ? [...prev, odp.id] : prev.filter(id => id !== odp.id)
                                    );
                                  }}
                                  className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500 cursor-pointer accent-rose-600"
                                />
                              </td>
                            )}
                            <td className="py-2.5 px-3.5 text-center text-slate-400 font-bold text-[11px] whitespace-nowrap">{rowNum}</td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <span className="font-bold text-slate-800 font-mono text-[11px] bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                {odp.kodeOdp || odp.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
                                {odp.stasiun || '-'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-700 font-semibold whitespace-nowrap">{odp.kodeOdc || '-'}</td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap min-w-[190px]">
                              <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-100 whitespace-nowrap">
                                {odp.tahapPembangunan || odp.tahap_pembangunan || 'Tanpa Tahap'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${pct >= 100 ? 'bg-rose-100 text-rose-700 border border-rose-200' :
                                pct >= 75 ? 'bg-amber-100 text-amber-700 border border-amber-200' :
                                  'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                }`}>
                                {terpakai}/{kapasitas} ({pct.toFixed(0)}%)
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-[11px] text-slate-500 font-mono whitespace-nowrap">
                              {hasCoords ? (
                                <a
                                  href={`https://www.google.com/maps?q=${odp.latitude},${odp.longitude}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1"
                                  title="Lihat di Google Maps"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Icon name="map-pin" size={11} className="shrink-0" />
                                  <span>{odp.latitude}, {odp.longitude}</span>
                                </a>
                              ) : (
                                <span className="text-slate-300 italic">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleOpenEdit(odp)}
                                  className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                                  title="Edit ODP"
                                >
                                  <Icon name="edit-3" size={14} />
                                </button>
                                <button
                                  onClick={() => setDeletingOdp(odp)}
                                  className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                  title="Hapus ODP"
                                >
                                  <Icon name="trash-2" size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            </div>

            {/* FOOTER & PAGINATION */}
            <div className="p-3 sm:p-4 border-t border-slate-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-3 shrink-0">
              <div className="text-[11px] sm:text-xs text-slate-500 font-medium">
                Menampilkan <strong className="text-slate-800">{filteredManageOdps.length === 0 ? 0 : (managePage - 1) * MANAGE_ITEMS_PER_PAGE + 1}</strong> - <strong className="text-slate-800">{Math.min(managePage * MANAGE_ITEMS_PER_PAGE, filteredManageOdps.length)}</strong> dari <strong className="text-slate-800">{filteredManageOdps.length}</strong> ODP
              </div>
              <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-2">
                <button
                  onClick={() => setManagePage(p => Math.max(1, p - 1))}
                  disabled={managePage === 1}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  Sebelumnya
                </button>
                <span className="text-xs font-bold text-slate-700 px-2">
                  Hal {managePage} / {totalManagePages}
                </span>
                <button
                  onClick={() => setManagePage(p => Math.min(totalManagePages, p + 1))}
                  disabled={managePage >= totalManagePages}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
      </MobileBottomSheet>

      {/* MODAL EDIT ODP */}
      {editingOdp && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/70">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col relative animate-scale-up overflow-hidden border border-slate-100">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-blue-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Icon name="edit-3" size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Edit Data ODP</h3>
                  <p className="text-xs text-slate-500 font-mono font-medium">{editingOdp.kode_odp}</p>
                </div>
              </div>
              <button onClick={() => !isSavingEdit && setEditingOdp(null)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer">
                <Icon name="x" size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEditOdp} className="p-5 space-y-3.5 text-xs text-slate-700">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Kode ODP <span className="text-rose-500">*</span></label>
                  <input
                    required
                    value={editingOdp.kode_odp}
                    onChange={(e) => setEditingOdp({ ...editingOdp, kode_odp: e.target.value, label: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Kode ODC</label>
                  <input
                    value={editingOdp.kode_odc}
                    onChange={(e) => setEditingOdp({ ...editingOdp, kode_odc: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Stasiun <span className="text-rose-500">*</span></label>
                  <select
                    required
                    value={editingOdp.stasiun}
                    onChange={(e) => setEditingOdp({ ...editingOdp, stasiun: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-bold cursor-pointer"
                  >
                    {uniqueStations.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Kapasitas (Port)</label>
                  <input
                    type="number"
                    min="1"
                    max="144"
                    value={editingOdp.kapasitas}
                    onChange={(e) => setEditingOdp({ ...editingOdp, kapasitas: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Tahap Pembangunan</label>
                <input
                  value={editingOdp.tahap_pembangunan}
                  onChange={(e) => setEditingOdp({ ...editingOdp, tahap_pembangunan: e.target.value })}
                  placeholder="Contoh: Percepatan 2080HP"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Latitude</label>
                  <input
                    value={editingOdp.latitude}
                    onChange={(e) => setEditingOdp({ ...editingOdp, latitude: e.target.value })}
                    placeholder="-7.123456"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Longitude</label>
                  <input
                    value={editingOdp.longitude}
                    onChange={(e) => setEditingOdp({ ...editingOdp, longitude: e.target.value })}
                    placeholder="110.123456"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingOdp(null)}
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-all cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {isSavingEdit ? (
                    <><Icon name="loader" size={14} className="animate-spin" /> Menyimpan...</>
                  ) : (
                    <><Icon name="save" size={14} /> Simpan Perubahan</>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL KONFIRMASI HAPUS ODP */}
      {deletingOdp && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/70">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col relative animate-scale-up overflow-hidden border border-slate-100">
            <div className="p-5 border-b border-rose-100 flex items-center gap-3 bg-rose-50/70">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Icon name="trash-2" size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">Hapus Data ODP?</h3>
                <p className="text-xs text-rose-600 font-medium">Tindakan ini permanen dan tidak dapat dibatalkan</p>
              </div>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600">
              <p>Apakah Anda yakin ingin menghapus data ODP berikut dari database sistem?</p>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400">Kode ODP:</span>
                  <strong className="font-mono text-slate-800">{deletingOdp.kodeOdp || deletingOdp.label}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Stasiun:</span>
                  <span className="font-bold text-blue-700">{deletingOdp.stasiun}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Tahap:</span>
                  <span className="text-slate-700 font-medium">{deletingOdp.tahapPembangunan || deletingOdp.tahap_pembangunan || '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Port Terpakai:</span>
                  <span className={`font-bold ${Number(deletingOdp.portTerpakai ?? deletingOdp.port_terpakai) > 0 ? 'text-rose-600' : 'text-slate-600'}`}>
                    {deletingOdp.portTerpakai ?? deletingOdp.port_terpakai ?? 0} / {deletingOdp.kapasitas || 8} Port
                  </span>
                </div>
              </div>

              {Number(deletingOdp.portTerpakai ?? deletingOdp.port_terpakai) > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-start gap-2">
                  <Icon name="alert-triangle" size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span><strong>Perhatian:</strong> ODP ini masih memiliki {deletingOdp.portTerpakai ?? deletingOdp.port_terpakai} port pelanggan terpakai! Pastikan pelanggan telah dipindahkan sebelum menghapus.</span>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 flex justify-end gap-2.5 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setDeletingOdp(null)}
                disabled={isDeletingOdp}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold transition-all text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteOdp}
                disabled={isDeletingOdp}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-md flex items-center gap-1.5 transition-all text-xs cursor-pointer"
              >
                {isDeletingOdp ? (
                  <><Icon name="loader" size={14} className="animate-spin" /> Menghapus...</>
                ) : (
                  <><Icon name="trash-2" size={14} /> Ya, Hapus ODP</>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL HAPUS MASSAL ODP */}
      {showMassDeleteModal && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/70 animate-fade">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-modal">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mb-4">
                <Icon name="alert-triangle" size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-800 mb-2">
                {isManageSelectMode ? 'Hapus ODP Terpilih' : 'Hapus ODP Massal'}
              </h3>

              {!isManageSelectMode && uniqueTahapInFilter.length > 1 && (
                <div className="w-full text-left mb-4">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Pilih Tahap Pembangunan yang Ingin Dihapus</label>
                  <select
                    value={massDeleteTahap}
                    onChange={(e) => setMassDeleteTahap(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-shadow appearance-none"
                    style={{ backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2364748b%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.4-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right .7rem top 50%', backgroundSize: '.65rem auto' }}
                  >
                    <option value="ALL">Semua Tahap Pembangunan ({filteredManageOdps.length} ODP)</option>
                    {uniqueTahapInFilter.map(th => (
                      <option key={th} value={th}>
                        {th} ({filteredManageOdps.filter(o => (o.tahapPembangunan || o.tahap_pembangunan || o.Tahap) === th).length} ODP)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <p className="text-sm text-slate-600">
                Anda yakin ingin menghapus permanen <strong>{targetMassDeleteOdps.length} ODP</strong> {isManageSelectMode ? 'yang dicentang' : 'ini'}?
              </p>

              {isManageSelectMode && targetMassDeleteOdps.length > 0 && (
                <div className="w-full max-h-28 overflow-y-auto bg-slate-50 border border-slate-200 rounded-xl p-2 my-2.5 flex flex-wrap gap-1 text-left custom-scrollbar">
                  {targetMassDeleteOdps.slice(0, 30).map(o => (
                    <span key={o.id} className="text-[10px] font-mono font-bold bg-white border border-slate-200 text-slate-700 px-1.5 py-0.5 rounded">
                      {o.kodeOdp || o.label}
                    </span>
                  ))}
                  {targetMassDeleteOdps.length > 30 && (
                    <span className="text-[10px] font-semibold text-slate-400 self-center">
                      +{targetMassDeleteOdps.length - 30} lainnya...
                    </span>
                  )}
                </div>
              )}

              <div className="w-full bg-rose-50 border border-rose-100 rounded-xl p-3 mt-2 text-xs text-rose-800 text-left">
                <span className="font-bold block mb-1">Perhatian:</span>
                Tindakan ini tidak dapat dibatalkan. {isManageSelectMode ? `${targetMassDeleteOdps.length} ODP yang dicentang` : 'Semua ODP dalam daftar filter saat ini'} akan dihapus dari sistem.
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex gap-3 justify-end">
              <button
                onClick={() => setShowMassDeleteModal(false)}
                disabled={isMassDeleting}
                className="px-4 py-2 rounded-xl text-slate-600 font-bold hover:bg-slate-200 transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleMassDeleteOdp}
                disabled={isMassDeleting}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-md flex items-center gap-1.5 transition-all text-xs cursor-pointer disabled:opacity-70"
              >
                {isMassDeleting ? (
                  <><Icon name="loader" size={14} className="animate-spin" /> Menghapus...</>
                ) : (
                  <><Icon name="trash-2" size={14} /> Ya, Hapus {targetMassDeleteOdps.length} ODP</>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL UBAH TAHAP PEMBANGUNAN MASSAL */}
      {showMassUpdateTahapModal && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/70 animate-fade">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-modal">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mb-4">
                <Icon name="tag" size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-800 mb-1">Ubah Tahap Massal</h3>
              <p className="text-xs text-slate-600 mb-4 leading-relaxed">
                Perbarui tahap pembangunan untuk <strong>{filteredManageOdps.length} ODP</strong> yang sedang tampil pada filter saat ini.
              </p>

              <div className="w-full text-left mb-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Pilih Tahap Pembangunan Baru
                  </label>
                  <span className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
                    <Icon name="lock" size={10} /> Terkunci PO Release
                  </span>
                </div>
                <select
                  value={massUpdateNewTahap}
                  onChange={(e) => setMassUpdateNewTahap(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-shadow cursor-pointer"
                >
                  <option value="" disabled>-- Pilih dari Daftar PO Release --</option>
                  {massUpdateAvailableTahaps.map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              <div className="w-full bg-amber-50 border border-amber-200/80 rounded-xl p-3 mt-3 text-xs text-amber-800 text-left leading-relaxed">
                <span className="font-bold block mb-1">Perhatian:</span>
                Tindakan ini akan langsung memperbarui kolom tahap pembangunan pada database Supabase untuk seluruh {filteredManageOdps.length} ODP terpilih.
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex gap-3 justify-end">
              <button
                onClick={() => setShowMassUpdateTahapModal(false)}
                disabled={isMassUpdatingTahap}
                className="px-4 py-2 rounded-xl text-slate-600 font-bold hover:bg-slate-200 transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleMassUpdateTahap}
                disabled={isMassUpdatingTahap || !massUpdateNewTahap.trim()}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-md flex items-center gap-1.5 transition-all text-xs cursor-pointer disabled:opacity-50"
              >
                {isMassUpdatingTahap ? (
                  <><Icon name="loader" size={14} className="animate-spin" /> Memperbarui...</>
                ) : (
                  <><Icon name="check" size={14} /> Ya, Ubah {filteredManageOdps.length} ODP</>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// ==========================================

export default OkupansiView;
