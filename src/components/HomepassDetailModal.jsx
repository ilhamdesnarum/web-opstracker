import React, { useState, useMemo, useEffect } from 'react';
import MobileBottomSheet from './MobileBottomSheet';
import { 
  X, 
  Search, 
  Layers, 
  CheckCircle2, 
  Building2, 
  FileText, 
  Filter, 
  Sparkles,
  ChevronRight,
  TrendingUp,
  Percent
} from 'lucide-react';
import { toProperCase, isPoPercepatan, isPoInnercity } from '../utils';

export const HomepassDetailModal = ({
  isOpen,
  onClose,
  dynamicStationData = [],
  detailPoData = [],
  totals = {},
  totalRfs = 0,
  projectHubMap = null,
  onSelectStation
}) => {
  // State
  const [activeTab, setActiveTab] = useState('station'); // 'station' | 'po'
  const [searchTerm, setSearchTerm] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('ALL'); // 'ALL' | 'REGULER' | 'PERCEPATAN'
  const [rfsFilter, setRfsFilter] = useState('ALL'); // 'ALL' | 'HAS_RFS' | 'NO_RFS'
  const [selectedStationName, setSelectedStationName] = useState('ALL');

  // Handle ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Pre-group POs by station
  const stationPoMap = useMemo(() => {
    const map = new Map();
    const stationList = (dynamicStationData || []).map(row => {
      const stName = row.stasiun;
      let targetSt = String(stName).toLowerCase().trim();
      if (targetSt === 'tawang') targetSt = 'semarang tawang';
      map.set(stName, []);
      return { stName, targetSt };
    });

    const findStationEntry = (rawName) => {
      if (!rawName) return null;
      let s = String(rawName).toLowerCase().trim();
      if (s === 'tawang') s = 'semarang tawang';
      let match = stationList.find(item => item.targetSt === s);
      if (match) return match;
      return stationList.find(item => item.targetSt.includes(s) || s.includes(item.targetSt)) || null;
    };

    (detailPoData || []).forEach(po => {
      const match = findStationEntry(po.stasiun);
      if (match) {
        const arr = map.get(match.stName) || [];
        arr.push(po);
        map.set(match.stName, arr);
      }
    });

    return map;
  }, [dynamicStationData, detailPoData]);

  // 1. Station Rows with Calculated RFS and HP
  const stationRows = useMemo(() => {
    return (dynamicStationData || []).map(row => {
      const stName = row.stasiun;
      const pos = stationPoMap.get(stName) || [];
      const hpReg = row.hpReguler !== undefined ? Number(row.hpReguler) : Number(row.hpTerbangun || 0);
      const hpPerc = row.hpPercepatan !== undefined ? Number(row.hpPercepatan) : Number(row.hpPercepatanVal || 0);
      const posInnerHp = pos.reduce((acc, p) => {
        if (isPoInnercity(p)) {
          return acc + Number(p.hpInnercity || p.hp_innercity || p.hpReguler || p.hp_reguler || 0);
        }
        return acc;
      }, 0);
      const hpInner = row.hpInnercity !== undefined ? Number(row.hpInnercity) : (Number(row.hpInnercityVal || 0) || posInnerHp);
      const totalHp = hpReg + hpPerc + hpInner;
      const rfs = pos.reduce((acc, p) => acc + Number(p.hp_rfs || p.hpRfs || 0), 0);
      const rfsRatio = totalHp > 0 ? (rfs / totalHp) * 100 : 0;

      let phAktual = 0;
      let phOdp = 0;
      if (projectHubMap) {
        pos.forEach(p => {
          const pKey = p.id || p.noPoRelease || `${stName}_${p.tahapPembangunan || ''}_${p.noPoRelease || ''}`;
          const ph = projectHubMap[pKey] || (p.noPoRelease ? projectHubMap[p.noPoRelease] : null);
          if (ph) {
            phAktual += Number(ph.hp_aktual || 0);
            phOdp += Number(ph.total_odp || 0);
          }
        });
      }

      return {
        stasiun: stName,
        pos,
        poCount: pos.length,
        hpReg,
        hpPerc,
        hpInner,
        totalHp,
        rfs,
        rfsRatio,
        phAktual,
        phOdp
      };
    });
  }, [dynamicStationData, stationPoMap, projectHubMap]);

  // Filtered Station Rows
  const filteredStationRows = useMemo(() => {
    return stationRows.filter(row => {
      const q = searchTerm.toLowerCase().trim();
      const matchSearch = !q || row.stasiun.toLowerCase().includes(q);

      let matchSegment = true;
      if (segmentFilter === 'REGULER') matchSegment = row.hpReg > 0;
      if (segmentFilter === 'PERCEPATAN') matchSegment = row.hpPerc > 0;
      if (segmentFilter === 'INNERCITY') matchSegment = row.hpInner > 0 || (row.pos || []).some(p => isPoInnercity(p));

      let matchRfs = true;
      if (rfsFilter === 'HAS_RFS') matchRfs = row.rfs > 0;
      if (rfsFilter === 'NO_RFS') matchRfs = row.rfs === 0;

      return matchSearch && matchSegment && matchRfs;
    });
  }, [stationRows, searchTerm, segmentFilter, rfsFilter]);

  // 2. All PO Rows with Segment & RFS info
  const poRows = useMemo(() => {
    return (detailPoData || []).map(po => {
      const isPerc = isPoPercepatan(po);
      const isInner = isPoInnercity(po);
      let hpReg = Number(po.hpReguler || po.hp_reguler || 0);
      let hpPerc = Number(po.hpPercepatan || po.hp_percepatan || 0);
      let hpInner = Number(po.hpInnercity || po.hp_innercity || 0);

      if (isInner) {
        if (!hpInner) hpInner = hpReg || hpPerc || 0;
        hpReg = 0;
        hpPerc = 0;
      } else if (isPerc) {
        hpReg = 0;
      } else {
        hpPerc = 0;
      }

      const totalHp = hpReg + hpPerc + hpInner;
      const rfs = Number(po.hp_rfs || po.hpRfs || 0);
      const rfsRatio = totalHp > 0 ? (rfs / totalHp) * 100 : 0;
      const tahap = po.tahapPembangunan || po.tahap_pembangunan || (isInner ? 'Innercity' : (isPerc ? 'Percepatan' : 'Reguler'));
      const poKey = po.id || po.noPoRelease || `${po.stasiun || ''}_${po.tahapPembangunan || ''}_${po.noPoRelease || ''}`;
      const ph = projectHubMap ? (projectHubMap[poKey] || (po.noPoRelease ? projectHubMap[po.noPoRelease] : null)) : null;

      return {
        ...po,
        isPerc,
        isInner,
        tahap,
        hpReg,
        hpPerc,
        hpInner,
        totalHp,
        rfs,
        rfsRatio,
        phAktual: ph ? Number(ph.hp_aktual || 0) : 0,
        phOdp: ph ? Number(ph.total_odp || 0) : 0,
        phTarget: ph ? Number(ph.target_hp || 0) : 0
      };
    });
  }, [detailPoData, projectHubMap]);

  // Filtered PO Rows
  const filteredPoRows = useMemo(() => {
    return poRows.filter(po => {
      const q = searchTerm.toLowerCase().trim();
      const noPo = String(po.noPoRelease || po.no_po_release || '').toLowerCase();
      const stName = String(po.stasiun || '').toLowerCase();
      const tahap = String(po.tahap || '').toLowerCase();

      const matchSearch = !q || noPo.includes(q) || stName.includes(q) || tahap.includes(q);

      let matchStation = true;
      if (selectedStationName !== 'ALL') {
        matchStation = String(po.stasiun || '').toLowerCase().trim() === selectedStationName.toLowerCase().trim();
      }

      let matchSegment = true;
      if (segmentFilter === 'REGULER') matchSegment = !po.isPerc && !po.isInner;
      if (segmentFilter === 'PERCEPATAN') matchSegment = po.isPerc;
      if (segmentFilter === 'INNERCITY') matchSegment = po.isInner;

      let matchRfs = true;
      if (rfsFilter === 'HAS_RFS') matchRfs = po.rfs > 0;
      if (rfsFilter === 'NO_RFS') matchRfs = po.rfs === 0;

      return matchSearch && matchStation && matchSegment && matchRfs;
    });
  }, [poRows, searchTerm, selectedStationName, segmentFilter, rfsFilter]);

  // Summary Totals from Active Filter
  const activeStationTotals = useMemo(() => {
    return filteredStationRows.reduce(
      (acc, r) => ({
        poCount: acc.poCount + r.poCount,
        hpReg: acc.hpReg + r.hpReg,
        hpPerc: acc.hpPerc + r.hpPerc,
        hpInner: acc.hpInner + r.hpInner,
        totalHp: acc.totalHp + r.totalHp,
        rfs: acc.rfs + r.rfs,
        phAktual: acc.phAktual + r.phAktual,
        phOdp: acc.phOdp + r.phOdp
      }),
      { poCount: 0, hpReg: 0, hpPerc: 0, hpInner: 0, totalHp: 0, rfs: 0, phAktual: 0, phOdp: 0 }
    );
  }, [filteredStationRows]);

  const activePoTotals = useMemo(() => {
    return filteredPoRows.reduce(
      (acc, r) => ({
        hpReg: acc.hpReg + r.hpReg,
        hpPerc: acc.hpPerc + r.hpPerc,
        hpInner: acc.hpInner + r.hpInner,
        totalHp: acc.totalHp + r.totalHp,
        rfs: acc.rfs + r.rfs,
        phAktual: acc.phAktual + r.phAktual,
        phOdp: acc.phOdp + r.phOdp
      }),
      { hpReg: 0, hpPerc: 0, hpInner: 0, totalHp: 0, rfs: 0, phAktual: 0, phOdp: 0 }
    );
  }, [filteredPoRows]);

  const totalHpGlobal = Number(totals.hpTerbangun || 0);
  const totalHpRegGlobal = Number(totals.hpReguler || 0);
  const totalHpPercGlobal = Number(totals.hpPercepatan || 0);
  const totalHpInnerGlobal = Number(totals.hpInnercity || 0);
  const rfsRatioGlobal = totalHpGlobal > 0 ? ((totalRfs / totalHpGlobal) * 100).toFixed(2) : "0.00";
  const rfsPendingGlobal = Math.max(0, totalHpGlobal - totalRfs);

  return (
    <MobileBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-6xl"
      desktopMaxHeightClass="sm:max-h-[90vh]"
      borderClass="border-slate-200"
      zIndexClass="z-[10000]"
    >
        {/* Header */}
        <div className="px-4 py-3 sm:p-5 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <Layers size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 tracking-tight truncate">
                  Rincian Kapasitas Homepass & RFS
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap">
                  {dynamicStationData.length} Stasiun • {detailPoData.length} PO
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-500 mt-0.5 truncate">
                Audit sebaran alokasi Homepass (HP) dan kesiapan Ready For Service (RFS) dari setiap Stasiun dan PO Release.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors cursor-pointer shrink-0 ml-2"
            title="Tutup (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body di Mobile, Split Fixed+Scroll di Desktop */}
        <div className="flex-1 min-h-0 overflow-y-auto sm:overflow-hidden sm:flex sm:flex-col custom-scrollbar">
        {/* Global Summary KPI Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 p-3 sm:p-5 bg-white border-b border-slate-100 shrink-0">
          {/* Card 1: Total Homepass */}
          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Layers size={13} className="text-blue-600" /> Total Homepass (HP)
              </span>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 bg-blue-50 text-blue-700 rounded border border-blue-100">
                Kapasitas
              </span>
            </div>
            <div className="flex items-baseline gap-1 my-1">
              <span className="text-2xl font-black text-slate-800 tracking-tight">
                {totalHpGlobal.toLocaleString('id-ID')}
              </span>
              <span className="text-xs font-bold text-slate-400">HP</span>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-slate-200/60 mt-1 flex-wrap gap-1.5">
              <span className="flex items-center gap-1 text-slate-600">
                <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0"></span>
                Reguler: <strong className="text-blue-700 font-extrabold">{totalHpRegGlobal.toLocaleString('id-ID')}</strong>
              </span>
              <span className="flex items-center gap-1 text-slate-600">
                <span className="w-2 h-2 rounded-full bg-purple-600 shrink-0"></span>
                Percepatan: <strong className="text-purple-700 font-extrabold">{totalHpPercGlobal.toLocaleString('id-ID')}</strong>
              </span>
              {totalHpInnerGlobal > 0 && (
                <span className="flex items-center gap-1 text-slate-600">
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
                  Innercity: <strong className="text-amber-700 font-extrabold">{totalHpInnerGlobal.toLocaleString('id-ID')}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Card 2: Total RFS */}
          <div className="p-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/30 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-600" /> Total Ready For Service (RFS)
              </span>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded border border-emerald-200">
                {rfsRatioGlobal}% Siap
              </span>
            </div>
            <div className="flex items-baseline gap-1 my-1">
              <span className="text-2xl font-black text-emerald-700 tracking-tight">
                {totalRfs.toLocaleString('id-ID')}
              </span>
              <span className="text-xs font-bold text-emerald-700/70">RFS</span>
              <span className="text-[11px] text-slate-400 font-medium ml-1">
                / {totalHpGlobal.toLocaleString('id-ID')} HP
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-emerald-100 mt-1">
              <span className="text-slate-500 font-medium">
                Sisa belum RFS: <strong className="text-amber-700 font-bold">{rfsPendingGlobal.toLocaleString('id-ID')} HP</strong>
              </span>
              <span className="text-emerald-700 font-bold">
                {detailPoData.filter(p => Number(p.hp_rfs || p.hpRfs || 0) > 0).length} PO RFS
              </span>
            </div>
          </div>

          {/* Card 3: Sebaran & Rasio */}
          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Building2 size={13} className="text-blue-600" /> Sebaran Jaringan
              </span>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded">
                Portfolio
              </span>
            </div>
            <div className="flex items-baseline gap-1 my-1">
              <span className="text-2xl font-black text-slate-800 tracking-tight">
                {dynamicStationData.length}
              </span>
              <span className="text-xs font-bold text-slate-400">Stasiun</span>
              <span className="text-slate-300 font-light mx-1">•</span>
              <span className="text-xl font-black text-slate-700 tracking-tight">
                {detailPoData.length}
              </span>
              <span className="text-xs font-bold text-slate-400">PO Release</span>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-slate-200/60 mt-1 text-slate-500">
              <span>
                Rata-rata HP per Stasiun: <strong className="text-slate-700 font-bold">{(totalHpGlobal / (dynamicStationData.length || 1)).toFixed(0)} HP</strong>
              </span>
              <span>
                Rata-rata per PO: <strong className="text-slate-700 font-bold">{(totalHpGlobal / (detailPoData.length || 1)).toFixed(0)} HP</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Toolbar & Filters */}
        <div className="p-3 sm:p-4 bg-slate-50/50 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          
          {/* Tab Selection */}
          <div className="grid grid-cols-2 sm:inline-flex items-center bg-slate-200/70 p-1 rounded-xl w-full sm:w-auto">
            <button
              onClick={() => setActiveTab('station')}
              className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'station'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 size={13} />
              <span>Per Stasiun ({stationRows.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('po')}
              className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'po'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText size={13} />
              <span>Per PO Release ({detailPoData.length})</span>
            </button>
          </div>

          {/* Search & Select Controls */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 flex-1 sm:justify-end">
            {/* Search Input */}
            <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[180px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                placeholder={activeTab === 'station' ? "Cari stasiun..." : "Cari no PO, stasiun, tahap..."}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400"
              />
            </div>

            <div className={`grid gap-2 sm:flex sm:items-center ${activeTab === 'po' ? 'grid-cols-2' : 'grid-cols-2'}`}>
              {/* Filter Segmen */}
              <select
                value={segmentFilter}
                onChange={(e) => setSegmentFilter(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none cursor-pointer focus:border-blue-500"
              >
                <option value="ALL">Semua Segmen</option>
                <option value="REGULER">Hanya Reguler</option>
                <option value="PERCEPATAN">Hanya Percepatan</option>
                <option value="INNERCITY">Hanya Innercity</option>
              </select>

              {/* Filter RFS */}
              <select
                value={rfsFilter}
                onChange={(e) => setRfsFilter(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none cursor-pointer focus:border-blue-500"
              >
                <option value="ALL">Semua RFS</option>
                <option value="HAS_RFS">Sudah RFS (&gt;0)</option>
                <option value="NO_RFS">Belum RFS (0)</option>
              </select>

              {/* Filter Stasiun jika tab PO */}
              {activeTab === 'po' && (
                <select
                  value={selectedStationName}
                  onChange={(e) => setSelectedStationName(e.target.value)}
                  className="col-span-2 sm:col-span-1 w-full sm:w-auto px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none cursor-pointer focus:border-blue-500 sm:max-w-[150px] truncate"
                >
                  <option value="ALL">Semua Stasiun</option>
                  {dynamicStationData.map((st, sIdx) => (
                    <option key={sIdx} value={st.stasiun}>{toProperCase(st.stasiun)}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Table Content (Card List di Mobile, Tabel di Desktop) */}
        <div className="sm:overflow-y-auto sm:flex-1 sm:min-h-[300px] bg-white custom-scrollbar">
          {activeTab === 'station' ? (
            /* TAB 1: RINCIAN PER STASIUN */
            <>
            {/* Mobile Cards */}
            <div className="sm:hidden p-3 space-y-2.5">
              {filteredStationRows.length === 0 ? (
                <div className="py-10 text-center text-slate-400">
                  <Building2 size={32} className="opacity-30 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-slate-600">Tidak ada stasiun yang cocok dengan filter</p>
                </div>
              ) : (
                filteredStationRows.map((row, idx) => (
                  <div key={idx} className="p-3 rounded-xl border border-slate-200/80 bg-white shadow-2xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-bold text-slate-400 w-4 shrink-0">#{idx + 1}</span>
                        <span className="font-extrabold text-slate-800 text-xs truncate">{toProperCase(row.stasiun)}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 whitespace-nowrap shrink-0">
                          {row.poCount} PO
                        </span>
                      </div>
                      <button
                        onClick={() => {
                          setSelectedStationName(row.stasiun);
                          setActiveTab('po');
                        }}
                        className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-lg inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                      >
                        <span>Rincian PO</span>
                        <ChevronRight size={11} />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[10px] pt-1.5 border-t border-slate-100">
                      <div className="bg-blue-50/50 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500">Reguler</span>
                        <strong className="text-blue-700 font-bold">{row.hpReg.toLocaleString('id-ID')}</strong>
                      </div>
                      <div className="bg-purple-50/50 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500">Percepatan</span>
                        <strong className="text-purple-700 font-bold">{row.hpPerc.toLocaleString('id-ID')}</strong>
                      </div>
                      <div className="bg-amber-50/50 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500">Innercity</span>
                        <strong className="text-amber-700 font-bold">{row.hpInner > 0 ? row.hpInner.toLocaleString('id-ID') : '-'}</strong>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] pt-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-slate-600">Total: <strong className="text-slate-900">{row.totalHp.toLocaleString('id-ID')}</strong></span>
                        <span className="text-emerald-700">RFS: <strong>{row.rfs.toLocaleString('id-ID')}</strong></span>
                        {row.phAktual > 0 && (
                          <span className="text-indigo-700">PH: <strong>{row.phAktual.toLocaleString('id-ID')}</strong></span>
                        )}
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-extrabold shrink-0">
                        {row.rfsRatio.toFixed(0)}% RFS
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block relative overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 sticky top-0 z-10 text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 select-none">
                  <tr>
                    <th className="px-3.5 py-2.5 text-center w-12">No</th>
                    <th className="px-3.5 py-2.5">Stasiun</th>
                    <th className="px-3.5 py-2.5 text-center">Jml PO</th>
                    <th className="px-3.5 py-2.5 text-right bg-blue-50/40 text-blue-700">HP Reguler</th>
                    <th className="px-3.5 py-2.5 text-right bg-purple-50/40 text-purple-700">HP Percepatan</th>
                    <th className="px-3.5 py-2.5 text-right bg-amber-50/40 text-amber-700">HP Innercity</th>
                    <th className="px-3.5 py-2.5 text-right font-black text-slate-800">Total HP</th>
                    <th className="px-3.5 py-2.5 text-right bg-indigo-50/50 text-indigo-700" title="HP Aktual terpasang subcon dari Desnarum ProjectHub (1 ODP = 8 HP)">Aktual (PH)</th>
                    <th className="px-3.5 py-2.5 text-right bg-emerald-50/50 text-emerald-700">Total RFS</th>
                    <th className="px-3.5 py-2.5 text-center">Kesiapan RFS</th>
                    <th className="px-3.5 py-2.5 text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                  {filteredStationRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-400">
                        <Building2 size={36} className="opacity-30 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-600">Tidak ada stasiun yang cocok dengan filter</p>
                      </td>
                    </tr>
                  ) : (
                    filteredStationRows.map((row, idx) => (
                      <tr 
                        key={idx} 
                        className="hover:bg-blue-50/30 transition-colors group cursor-default"
                      >
                        <td className="px-3.5 py-2.5 text-center text-slate-400 font-semibold">{idx + 1}</td>
                        <td className="px-3.5 py-2.5">
                          <span className="font-extrabold text-slate-800 text-xs">
                            {toProperCase(row.stasiun)}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                            {row.poCount} PO
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-blue-700 bg-blue-50/10">
                          {row.hpReg.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-purple-700 bg-purple-50/10">
                          {row.hpPerc.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-amber-700 bg-amber-50/10">
                          {row.hpInner > 0 ? row.hpInner.toLocaleString('id-ID') : '-'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-extrabold text-slate-900">
                          {row.totalHp.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-indigo-700 bg-indigo-50/20">
                          {row.phAktual > 0 ? (
                            <div>
                              <span>{row.phAktual.toLocaleString('id-ID')}</span>
                              <span className="block text-[9px] font-semibold text-indigo-500">{row.phOdp} ODP</span>
                            </div>
                          ) : (
                            <span className="text-slate-300 font-normal">-</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-black text-emerald-700 bg-emerald-50/20">
                          {row.rfs.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 rounded-full"
                                style={{ width: `${Math.min(row.rfsRatio, 100)}%` }}
                              ></div>
                            </div>
                            <span className="text-[10px] font-bold text-slate-600 w-9 text-right">
                              {row.rfsRatio.toFixed(0)}%
                            </span>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <button
                            onClick={() => {
                              setSelectedStationName(row.stasiun);
                              setActiveTab('po');
                            }}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-50 px-2 py-1 rounded transition-colors inline-flex items-center gap-0.5 cursor-pointer"
                            title={`Lihat rincian PO di stasiun ${toProperCase(row.stasiun)}`}
                          >
                            <span>Rincian PO</span>
                            <ChevronRight size={11} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {/* Sticky Footer Total Row */}
                {filteredStationRows.length > 0 && (
                  <tfoot className="bg-slate-50 sticky bottom-0 z-10 border-t-2 border-slate-200 font-black text-xs">
                    <tr>
                      <td colSpan={2} className="px-3.5 py-3 text-slate-800 uppercase tracking-wide">
                        TOTAL ({filteredStationRows.length} Stasiun)
                      </td>
                      <td className="px-3.5 py-3 text-center text-slate-800">
                        {activeStationTotals.poCount} PO
                      </td>
                      <td className="px-3.5 py-3 text-right text-blue-700 bg-blue-50/30">
                        {activeStationTotals.hpReg.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-purple-700 bg-purple-50/30">
                        {activeStationTotals.hpPerc.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-amber-700 bg-amber-50/30">
                        {activeStationTotals.hpInner.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-slate-900 text-[13px]">
                        {activeStationTotals.totalHp.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-indigo-700 bg-indigo-50/30">
                        <div>
                          <span>{activeStationTotals.phAktual.toLocaleString('id-ID')}</span>
                          {activeStationTotals.phOdp > 0 && (
                            <span className="block text-[9px] font-semibold text-indigo-500">{activeStationTotals.phOdp} ODP</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-right text-emerald-700 bg-emerald-50/30 text-[13px]">
                        {activeStationTotals.rfs.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-center text-emerald-800">
                        {activeStationTotals.totalHp > 0
                          ? ((activeStationTotals.rfs / activeStationTotals.totalHp) * 100).toFixed(2)
                          : "0.00"}%
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            </>
          ) : (
            /* TAB 2: RINCIAN PER PO RELEASE */
            <>
            {/* Mobile Cards */}
            <div className="sm:hidden p-3 space-y-2.5">
              {filteredPoRows.length === 0 ? (
                <div className="py-10 text-center text-slate-400">
                  <FileText size={32} className="opacity-30 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-slate-600">Tidak ada PO Release yang cocok dengan filter</p>
                </div>
              ) : (
                filteredPoRows.map((po, idx) => (
                  <div key={idx} className="p-3 rounded-xl border border-slate-200/80 bg-white shadow-2xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-slate-800 text-[11px]">{po.noPoRelease || po.no_po_release || '-'}</span>
                          <span className="text-[10px] font-bold text-slate-500">• {toProperCase(po.stasiun || '-')}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border inline-block ${
                            po.isInner
                              ? 'bg-amber-50 text-amber-700 border-amber-200/60'
                              : po.isPerc
                                ? 'bg-purple-50 text-purple-700 border-purple-200/60'
                                : 'bg-blue-50 text-blue-700 border-blue-200/60'
                          }`}>
                            {po.tahap}
                          </span>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {po.jenisPo || po.jenis_po || 'Direct'}
                          </span>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${po.rfs > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                        {po.rfs > 0 ? 'RFS' : 'Proses'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] pt-1.5 border-t border-slate-100 flex-wrap">
                      <span className="text-slate-600">Total: <strong className="text-slate-900">{po.totalHp.toLocaleString('id-ID')} HP</strong></span>
                      <span className="text-emerald-700">RFS: <strong>{po.rfs.toLocaleString('id-ID')}</strong></span>
                      {po.phAktual > 0 && (
                        <span className="text-indigo-700">PH: <strong>{po.phAktual.toLocaleString('id-ID')}</strong></span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block relative overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 sticky top-0 z-10 text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 select-none">
                  <tr>
                    <th className="px-3.5 py-2.5 text-center w-12">No</th>
                    <th className="px-3.5 py-2.5">Nomor PO Release</th>
                    <th className="px-3.5 py-2.5">Stasiun</th>
                    <th className="px-3.5 py-2.5 text-center">Tahap Pembangunan</th>
                    <th className="px-3.5 py-2.5 text-center">Jenis PO</th>
                    <th className="px-3.5 py-2.5 text-right bg-blue-50/40 text-blue-700">HP Reguler</th>
                    <th className="px-3.5 py-2.5 text-right bg-purple-50/40 text-purple-700">HP Percepatan</th>
                    <th className="px-3.5 py-2.5 text-right bg-amber-50/40 text-amber-700">HP Innercity</th>
                    <th className="px-3.5 py-2.5 text-right font-black text-slate-800">Total HP</th>
                    <th className="px-3.5 py-2.5 text-right bg-indigo-50/50 text-indigo-700" title="HP Aktual terpasang subcon dari Desnarum ProjectHub (1 ODP = 8 HP)">Aktual (PH)</th>
                    <th className="px-3.5 py-2.5 text-right bg-emerald-50/50 text-emerald-700">HP RFS</th>
                    <th className="px-3.5 py-2.5 text-center">Status RFS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                  {filteredPoRows.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-12 text-center text-slate-400">
                        <FileText size={36} className="opacity-30 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-600">Tidak ada PO Release yang cocok dengan filter</p>
                      </td>
                    </tr>
                  ) : (
                    filteredPoRows.map((po, idx) => (
                      <tr 
                        key={idx} 
                        className="hover:bg-blue-50/30 transition-colors group cursor-default"
                      >
                        <td className="px-3.5 py-2.5 text-center text-slate-400 font-semibold">{idx + 1}</td>
                        <td className="px-3.5 py-2.5 font-mono font-bold text-slate-800 text-[11px]">
                          {po.noPoRelease || po.no_po_release || '-'}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-slate-700">
                          {toProperCase(po.stasiun || '-')}
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded border inline-block ${
                            po.isInner
                              ? 'bg-amber-50 text-amber-700 border-amber-200/60'
                              : po.isPerc
                                ? 'bg-purple-50 text-purple-700 border-purple-200/60'
                                : 'bg-blue-50 text-blue-700 border-blue-200/60'
                          }`}>
                            {po.tahap}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {po.jenisPo || po.jenis_po || 'Direct'}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-blue-700 bg-blue-50/10">
                          {po.hpReg > 0 ? po.hpReg.toLocaleString('id-ID') : '-'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-purple-700 bg-purple-50/10">
                          {po.hpPerc > 0 ? po.hpPerc.toLocaleString('id-ID') : '-'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-amber-700 bg-amber-50/10">
                          {po.hpInner > 0 ? po.hpInner.toLocaleString('id-ID') : '-'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-extrabold text-slate-900">
                          {po.totalHp.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-indigo-700 bg-indigo-50/20">
                          {po.phAktual > 0 ? (
                            <div>
                              <span>{po.phAktual.toLocaleString('id-ID')}</span>
                              <span className="block text-[9px] font-semibold text-indigo-500">{po.phOdp} ODP</span>
                            </div>
                          ) : (
                            <span className="text-slate-300 font-normal">-</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-black text-emerald-700 bg-emerald-50/20">
                          {po.rfs > 0 ? (
                            <span className="text-emerald-700 font-extrabold">
                              {po.rfs.toLocaleString('id-ID')}
                            </span>
                          ) : (
                            <span className="text-slate-300 font-normal">0</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          {po.rfs > 0 ? (
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 inline-flex items-center gap-1">
                              <CheckCircle2 size={10} />
                              {po.rfsRatio >= 100 ? 'RFS Lengkap' : `${po.rfsRatio.toFixed(0)}% RFS`}
                            </span>
                          ) : (
                            <span className="text-[10px] font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                              Belum RFS
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {/* Sticky Footer Total Row */}
                {filteredPoRows.length > 0 && (
                  <tfoot className="bg-slate-50 sticky bottom-0 z-10 border-t-2 border-slate-200 font-black text-xs">
                    <tr>
                      <td colSpan={5} className="px-3.5 py-3 text-slate-800 uppercase tracking-wide">
                        TOTAL ({filteredPoRows.length} PO)
                      </td>
                      <td className="px-3.5 py-3 text-right text-blue-700 bg-blue-50/30">
                        {activePoTotals.hpReg.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-purple-700 bg-purple-50/30">
                        {activePoTotals.hpPerc.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-amber-700 bg-amber-50/30">
                        {activePoTotals.hpInner.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-slate-900 text-[13px]">
                        {activePoTotals.totalHp.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-right text-indigo-700 bg-indigo-50/30">
                        <div>
                          <span>{activePoTotals.phAktual.toLocaleString('id-ID')}</span>
                          {activePoTotals.phOdp > 0 && (
                            <span className="block text-[9px] font-semibold text-indigo-500">{activePoTotals.phOdp} ODP</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-right text-emerald-700 bg-emerald-50/30 text-[13px]">
                        {activePoTotals.rfs.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3.5 py-3 text-center text-emerald-800">
                        {activePoTotals.totalHp > 0
                          ? ((activePoTotals.rfs / activePoTotals.totalHp) * 100).toFixed(2)
                          : "0.00"}%
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
        </>
          )}
        </div>
        </div>

        {/* Modal Footer */}
        <div className="p-3 sm:p-4 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-500 shrink-0 flex-wrap gap-2">
          <div className="hidden sm:flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1.5 font-bold text-slate-700">
              <span className="w-2 h-2 rounded-full bg-blue-600"></span>
              Reguler: {totalHpRegGlobal.toLocaleString('id-ID')} HP
            </span>
            <span className="text-slate-300">•</span>
            <span className="flex items-center gap-1.5 font-bold text-purple-700">
              <span className="w-2 h-2 rounded-full bg-purple-600"></span>
              Percepatan: {totalHpPercGlobal.toLocaleString('id-ID')} HP
            </span>
            {totalHpInnerGlobal > 0 && (
              <>
                <span className="text-slate-300">•</span>
                <span className="flex items-center gap-1.5 font-bold text-amber-700">
                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                  Innercity: {totalHpInnerGlobal.toLocaleString('id-ID')} HP
                </span>
              </>
            )}
            <span className="text-slate-300">•</span>
            <span className="flex items-center gap-1.5 font-bold text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
              RFS: {totalRfs.toLocaleString('id-ID')} RFS
            </span>
          </div>

          <button
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 sm:bg-slate-200 sm:hover:bg-slate-300 text-white sm:text-slate-800 font-bold transition-all cursor-pointer"
          >
            Tutup
          </button>
        </div>
    </MobileBottomSheet>
  );
};
