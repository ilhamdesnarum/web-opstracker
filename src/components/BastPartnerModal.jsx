import React, { useState, useMemo, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { standardizeDate } from '../utils.js';
import { formatToWibTime } from '../services/partnerBastService.js';
import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';

function extractJam(str) {
  return formatToWibTime(str);
}

export default function BastPartnerModal({
  isOpen,
  onClose,
  bastData = [],
  pelangganData = [],
  selectedDate = '',
  formattedDate = '',
  isLoading = false,
  isLive = true,
  lastSync = null,
  onRefresh = null,
  initialFilterStatus = 'ALL'
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStation, setSelectedStation] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState(initialFilterStatus || 'ALL');

  // Ref penampung fungsi dan status loading agar interval polling tidak ter-trigger ulang terus-menerus
  const isLoadingRef = useRef(isLoading);
  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  const hasRowsRef = useRef((bastData || []).length > 0);
  useEffect(() => {
    hasRowsRef.current = (bastData || []).length > 0;
  }, [bastData]);

  // Auto-sync saat modal terbuka (secara senyap di latar belakang agar daftar tidak berkedip/reset):
  // 1. Jika data sudah ada, sinkronkan secara silent; jika masih kosong, tampilkan loader awal
  // 2. Interval berkala tiap 60 detik secara silent, dan otomatis jeda saat tab browser tidak aktif
  useEffect(() => {
    if (!isOpen) return;

    if (onRefreshRef.current && !isLoadingRef.current) {
      onRefreshRef.current(hasRowsRef.current);
    }

    const intervalTimer = setInterval(() => {
      if (!document.hidden && onRefreshRef.current && !isLoadingRef.current) {
        onRefreshRef.current(true);
      }
    }, 60000);

    return () => clearInterval(intervalTimer);
  }, [isOpen]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      setFilterStatus(initialFilterStatus || 'ALL');
      setSearchTerm('');
      setSelectedStation('ALL');
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [isOpen, initialFilterStatus]);

  // Handle ESC key to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Rekonsiliasi 2 Arah: BAST Web Partner vs Report Petugas Lapangan
  const comparison = useMemo(() => {
    const fieldMap = new Map();
    const allActiveFieldMap = new Map();
    (pelangganData || []).forEach(p => {
      const pAkt = String(p.status_aktivasi || p.aktivasi || p.statusAktivasi || '').trim().toLowerCase();
      const isAktif = pAkt.includes('sudah') || pAkt === 'aktif';
      if (!isAktif) return;

      const rawAkt = p.tglAktivasi || p.tgl_aktivasi || p.timestampAktivasi || p.tglIkr || p.tgl_ikr || p.updatedAt || p.updated_at || p.tanggalRegistrasi || p.createdAt;
      const tAkt = standardizeDate(rawAkt);
      const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
      if (!id) return;

      const entry = {
        ...p,
        idPelanggan: id,
        namaPelanggan: p.namaPelanggan || p.nama_pelanggan || p.nama || 'Tanpa Nama',
        stasiun: p.stasiun || 'Tanpa Stasiun',
        petugas: p.petugasAktivasi || p.petugas_aktivasi || p.petugasIkr || p.petugas_ikr || p.petugas || 'Petugas Lapangan',
        jam: formatToWibTime(p.tglAktivasi || p.tgl_aktivasi || p.timestampAktivasi || p.tglIkr || p.tgl_ikr || p.updatedAt || p.updated_at),
        tglAktivasiStd: tAkt,
      };
      allActiveFieldMap.set(id, entry);

      if (tAkt === selectedDate) {
        fieldMap.set(id, entry);
      }
    });

    const bastIdSet = new Set();
    const bastMergedList = (bastData || []).map((b) => {
      const idUpper = String(b.idPelanggan || '').trim().toUpperCase();
      if (idUpper) bastIdSet.add(idUpper);
      const sameDayMatch = fieldMap.get(idUpper) || null;
      const anyDayMatch = sameDayMatch || allActiveFieldMap.get(idUpper) || null;
      return {
        ...b,
        idPelanggan: idUpper,
        namaPelanggan: b.namaPelanggan || (anyDayMatch ? anyDayMatch.namaPelanggan : 'Tanpa Nama'),
        stasiun: b.stasiun || (anyDayMatch ? anyDayMatch.stasiun : 'Tanpa Stasiun'),
        isBast: true,
        isReported: Boolean(anyDayMatch),
        isCrossDate: Boolean(!sameDayMatch && anyDayMatch),
        petugasLapangan: anyDayMatch ? anyDayMatch.petugas : null,
        jamReportLapangan: sameDayMatch
          ? sameDayMatch.jam
          : (anyDayMatch ? `${anyDayMatch.tglAktivasiStd ? anyDayMatch.tglAktivasiStd.split('-').reverse().join('/') : '-'}${anyDayMatch.jam && anyDayMatch.jam !== '00:00' ? ' ' + anyDayMatch.jam : ''}` : null),
        jamBast: b.jam || '-',
        category: anyDayMatch ? 'MATCHED' : 'UNREPORTED'
      };
    });

    // Pelanggan di Report Petugas yang BELUM ada di BAST Web Partner
    const unbastList = [];
    fieldMap.forEach((fieldItem, idUpper) => {
      if (!bastIdSet.has(idUpper)) {
        unbastList.push({
          idPelanggan: idUpper,
          namaPelanggan: fieldItem.namaPelanggan,
          stasiun: fieldItem.stasiun,
          jam: fieldItem.jam,
          jamBast: '-',
          jamReportLapangan: fieldItem.jam,
          petugasLapangan: fieldItem.petugas,
          isBast: false,
          isReported: true,
          category: 'UNBAST'
        });
      }
    });

    // Gabungkan list: seluruh BAST + seluruh UNBAST
    const allReconciledList = [...bastMergedList, ...unbastList].map((item, idx) => ({
      ...item,
      index: idx + 1
    }));

    const totalBast = bastMergedList.length;
    const fieldTotal = fieldMap.size;
    const reportedCount = bastMergedList.filter(item => item.isReported).length;
    const unreportedCount = bastMergedList.filter(item => !item.isReported).length;
    const unbastCount = unbastList.length;
    const totalAll = allReconciledList.length;

    return {
      allReconciledList,
      bastMergedList,
      unbastList,
      totalBast,
      fieldTotal,
      reportedCount,
      unreportedCount,
      unbastCount,
      totalAll
    };
  }, [bastData, pelangganData, selectedDate]);

  // Unique station list across all reconciled items
  const stations = useMemo(() => {
    const set = new Set();
    comparison.allReconciledList.forEach(item => {
      if (item.stasiun) set.add(item.stasiun);
    });
    return Array.from(set).sort();
  }, [comparison.allReconciledList]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    return comparison.allReconciledList.filter(item => {
      if (selectedStation !== 'ALL' && item.stasiun !== selectedStation) return false;
      if (filterStatus === 'MATCHED' && item.category !== 'MATCHED') return false;
      if (filterStatus === 'UNREPORTED' && item.category !== 'UNREPORTED') return false;
      if (filterStatus === 'UNBAST' && item.category !== 'UNBAST') return false;
      if (filterStatus === 'ALL_BAST' && !item.isBast) return false;

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const id = String(item.idPelanggan || '').toLowerCase();
        const nama = String(item.namaPelanggan || '').toLowerCase();
        const st = String(item.stasiun || '').toLowerCase();
        const pet = String(item.petugasLapangan || '').toLowerCase();
        return id.includes(term) || nama.includes(term) || st.includes(term) || pet.includes(term);
      }
      return true;
    });
  }, [comparison.allReconciledList, selectedStation, filterStatus, searchTerm]);

  return (
    <MobileBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      desktopMaxHeightClass="sm:h-[88vh] sm:max-h-[820px]"
    >
        {/* Header Modal */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-50 via-white to-emerald-50/30 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0 font-black text-[11px] sm:text-sm tracking-tight">
              BAST
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="text-xs sm:text-base lg:text-lg font-bold text-slate-800 leading-tight">
                  BAST Aktivasi Web Partner
                </h2>
                {isLive ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span className="sm:hidden">Live</span>
                    <span className="hidden sm:inline">Portal Mitra Real-Time</span>
                    <span className="hidden sm:inline text-emerald-600/80 font-semibold">• Auto-Sync 60d</span>
                    {lastSync && (
                      <span className="text-emerald-700 font-medium tabular-nums">
                        • {new Date(lastSync).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                    Histori DB
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
                Rekonsiliasi BAST vs Report pada <span className="font-semibold text-slate-700">{formattedDate || selectedDate}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onRefresh && (
              <button
                type="button"
                onClick={() => onRefresh(false)}
                disabled={isLoading}
                className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 w-8 h-8 sm:w-auto sm:h-auto sm:px-3.5 sm:py-1.5 rounded-xl border text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95 disabled:cursor-wait ${isLoading
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:border-emerald-300 hover:text-emerald-700'
                  }`}
                title="Perbarui data BAST terbaru"
              >
                <Icon
                  name="refresh-cw"
                  size={13}
                  className={`${isLoading ? 'animate-spin text-emerald-600' : 'text-slate-500 sm:text-slate-400'}`}
                />
                <span className="hidden sm:inline">{isLoading ? 'Menarik Data...' : 'Refresh'}</span>
                {isLoading && (
                  <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Icon name="x" size={16} strokeWidth={2.25} />
            </button>
          </div>
        </div>

        {/* Summary Metric Cards (Desktop) */}
        <div className="hidden sm:block p-5 bg-slate-50/70 border-b border-slate-100 shrink-0">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
            {/* Card 1: BAST Partner */}
            <button
              type="button"
              onClick={() => setFilterStatus('ALL_BAST')}
              className={`text-left bg-white p-2 sm:p-4 rounded-xl border shadow-xs flex items-center justify-between gap-2 cursor-pointer transition-all active:scale-[0.98] ${
                filterStatus === 'ALL_BAST'
                  ? 'border-emerald-400 ring-2 ring-emerald-500/20 bg-emerald-50/20'
                  : 'border-emerald-100 hover:border-emerald-300 hover:bg-emerald-50/20'
              }`}
              title="Klik untuk memfilter seluruh data BAST Web Partner"
            >
              <div className="min-w-0">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-600 block mb-0.5 truncate">
                  BAST Partner
                </span>
                <div className="flex items-baseline gap-1 sm:gap-1.5">
                  <span className="text-base sm:text-2xl font-black text-emerald-950 font-mono tabular-nums">
                    {comparison.totalBast}
                  </span>
                  <span className="text-[9px] sm:text-xs text-slate-400 font-medium hidden sm:inline">Pelanggan</span>
                </div>
              </div>
              <div className="hidden sm:flex w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 items-center justify-center shrink-0">
                <Icon name="check" size={16} strokeWidth={2.5} />
              </div>
            </button>

            {/* Card 2: Laporan Lapangan */}
            <button
              type="button"
              onClick={() => setFilterStatus('MATCHED')}
              className={`text-left bg-white p-2 sm:p-4 rounded-xl border shadow-xs flex items-center justify-between gap-2 cursor-pointer transition-all active:scale-[0.98] ${
                filterStatus === 'MATCHED'
                  ? 'border-blue-400 ring-2 ring-blue-500/20 bg-blue-50/20'
                  : 'border-blue-100 hover:border-blue-300 hover:bg-blue-50/20'
              }`}
              title="Klik untuk memfilter laporan petugas lapangan"
            >
              <div className="min-w-0">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-blue-600 block mb-0.5 truncate">
                  Report
                </span>
                <div className="flex items-baseline gap-1 sm:gap-1.5">
                  <span className="text-base sm:text-2xl font-black text-blue-950 font-mono tabular-nums">
                    {comparison.fieldTotal}
                  </span>
                  <span className="text-[9px] sm:text-xs text-slate-400 font-medium hidden sm:inline">Aktivasi</span>
                </div>
              </div>
              <div className="hidden sm:flex w-9 h-9 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 items-center justify-center shrink-0">
                <Icon name="clipboard-check" size={16} strokeWidth={2} />
              </div>
            </button>

            {/* Card 3: Selisih Status Rekonsiliasi */}
            <button
              type="button"
              onClick={() => {
                if (comparison.unbastCount > 0) setFilterStatus('UNBAST');
                else if (comparison.unreportedCount > 0) setFilterStatus('UNREPORTED');
                else setFilterStatus('ALL');
              }}
              className={`text-left p-2 sm:p-4 rounded-xl border shadow-xs flex items-center justify-between gap-2 cursor-pointer transition-all active:scale-[0.98] ${comparison.unbastCount === 0 && comparison.unreportedCount === 0
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 hover:border-emerald-300'
                  : comparison.unbastCount > 0 && comparison.unreportedCount === 0
                    ? 'bg-amber-50/80 border-amber-200/90 text-amber-950 hover:border-amber-300'
                    : 'bg-rose-50/80 border-rose-200/90 text-rose-950 hover:border-rose-300'
                }`}
              title="Klik untuk memfilter pelanggan dengan status selisih"
            >
              <div className="min-w-0">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider block mb-0.5 opacity-80 truncate">
                  Status
                </span>
                <div className="flex items-baseline gap-1 sm:gap-1.5">
                  <span className="text-base sm:text-2xl font-black font-mono tabular-nums">
                    {comparison.unbastCount === 0 && comparison.unreportedCount === 0
                      ? '0'
                      : comparison.unbastCount > 0 && comparison.unreportedCount === 0
                        ? comparison.unbastCount
                        : comparison.unreportedCount > 0 && comparison.unbastCount === 0
                          ? comparison.unreportedCount
                          : comparison.unbastCount + comparison.unreportedCount}
                  </span>
                  <span className="text-[9.5px] sm:text-xs font-semibold truncate">
                    {comparison.unbastCount === 0 && comparison.unreportedCount === 0
                      ? 'Sinkron'
                      : comparison.unbastCount > 0 && comparison.unreportedCount === 0
                        ? 'Belum BAST'
                        : comparison.unreportedCount > 0 && comparison.unbastCount === 0
                          ? 'Belum Lapor'
                          : 'Ada Selisih'}
                  </span>
                </div>
              </div>
              <div className={`hidden sm:flex w-9 h-9 rounded-lg border items-center justify-center shrink-0 ${
                comparison.unbastCount === 0 && comparison.unreportedCount === 0
                  ? 'bg-emerald-100/80 border-emerald-200 text-emerald-700'
                  : comparison.unbastCount > 0 && comparison.unreportedCount === 0
                    ? 'bg-amber-100/90 border-amber-200 text-amber-700'
                    : 'bg-rose-100/90 border-rose-200 text-rose-600'
              }`}>
                <Icon
                  name={
                    comparison.unbastCount === 0 && comparison.unreportedCount === 0
                      ? 'check-circle-2'
                      : comparison.unbastCount > 0 && comparison.unreportedCount === 0
                        ? 'clock'
                        : 'alert-triangle'
                  }
                  size={16}
                  strokeWidth={2.2}
                />
              </div>
            </button>
          </div>

          {/* Alert Banner 1: Pelanggan Sudah Lapor tapi Belum di-BAST */}
          {comparison.unbastCount > 0 && (
            <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-amber-50/90 border border-amber-200/90 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs animate-fade">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                  <Icon name="clock" size={14} strokeWidth={2.25} />
                </span>
                <div className="min-w-0">
                  <span className="font-bold text-slate-800">
                    Terdapat {comparison.unbastCount} pelanggan dilaporkan aktif oleh petugas
                  </span>
                  <span className="text-slate-600 block sm:inline sm:ml-1">
                    namun belum terbit BAST di Web Partner hari ini.
                  </span>
                </div>
              </div>
              {filterStatus !== 'UNBAST' && (
                <button
                  type="button"
                  onClick={() => setFilterStatus('UNBAST')}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-lg text-[11px] font-bold shrink-0 transition-all shadow-2xs cursor-pointer text-center inline-flex items-center justify-center gap-1.5"
                >
                  <span>Filter Belum BAST ({comparison.unbastCount})</span>
                  <Icon name="arrow-right" size={12} strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}

          {/* Alert Banner 2: Pelanggan BAST yang Belum Dilaporkan Petugas */}
          {comparison.unreportedCount > 0 && (
            <div className="mt-2.5 px-3.5 py-2.5 rounded-xl bg-rose-50/90 border border-rose-200/90 text-rose-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs animate-fade">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                  <Icon name="alert-triangle" size={14} strokeWidth={2.25} />
                </span>
                <div className="min-w-0">
                  <span className="font-bold text-slate-800">
                    Terdapat {comparison.unreportedCount} pelanggan BAST Web Partner
                  </span>
                  <span className="text-slate-600 block sm:inline sm:ml-1">
                    yang belum dilaporkan oleh petugas lapangan hari ini.
                  </span>
                </div>
              </div>
              {filterStatus !== 'UNREPORTED' && (
                <button
                  type="button"
                  onClick={() => setFilterStatus('UNREPORTED')}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white rounded-lg text-[11px] font-bold shrink-0 transition-all shadow-2xs cursor-pointer text-center inline-flex items-center justify-center gap-1.5"
                >
                  <span>Filter Belum Lapor ({comparison.unreportedCount})</span>
                  <Icon name="arrow-right" size={12} strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Filter and Search Bar */}
        <div className="px-3 py-2.5 sm:px-6 sm:py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2 sm:gap-2.5 bg-white shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 sm:pb-0">
            {/* Filter Pill: Semua */}
            <button
              type="button"
              onClick={() => setFilterStatus('ALL')}
              className={`px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${filterStatus === 'ALL'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
            >
              Semua ({comparison.totalAll})
            </button>

            {/* Filter Pill: Sudah Sinkron */}
            <button
              type="button"
              onClick={() => setFilterStatus('MATCHED')}
              className={`px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${filterStatus === 'MATCHED'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/60'
                }`}
            >
              Sinkron ({comparison.reportedCount})
            </button>

            {/* Filter Pill: Belum BAST Partner (Highlight saat ada data) */}
            <button
              type="button"
              onClick={() => setFilterStatus('UNBAST')}
              className={`px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${filterStatus === 'UNBAST'
                  ? 'bg-amber-600 text-white shadow-xs ring-2 ring-amber-400/30'
                  : comparison.unbastCount > 0
                    ? 'bg-amber-100/90 text-amber-900 border border-amber-300 hover:bg-amber-200/70'
                    : 'bg-slate-100 text-slate-400 border border-slate-200/60'
                }`}
            >
              {comparison.unbastCount > 0 && <Icon name="clock" size={11} strokeWidth={2.25} />}
              <span>Blm BAST ({comparison.unbastCount})</span>
            </button>

            {/* Filter Pill: Belum Lapor Lapangan */}
            <button
              type="button"
              onClick={() => setFilterStatus('UNREPORTED')}
              className={`px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${filterStatus === 'UNREPORTED'
                  ? 'bg-rose-600 text-white shadow-xs ring-2 ring-rose-400/30'
                  : comparison.unreportedCount > 0
                    ? 'bg-rose-100/90 text-rose-900 border border-rose-300 hover:bg-rose-200/70'
                    : 'bg-slate-100 text-slate-400 border border-slate-200/60'
                }`}
            >
              {comparison.unreportedCount > 0 && <Icon name="alert-triangle" size={11} strokeWidth={2.25} />}
              <span>Blm Lapor ({comparison.unreportedCount})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {/* Filter Stasiun */}
            <select
              value={selectedStation}
              onChange={(e) => setSelectedStation(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer hover:border-slate-300"
            >
              <option value="ALL">Semua Stasiun ({stations.length})</option>
              {stations.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>

            {/* Search Input */}
            <div className="relative flex-1 sm:w-52">
              <input
                type="text"
                placeholder="Cari ID, Nama..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all placeholder:text-slate-400"
              />
              <Icon name="search" size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Content Table / Card Container (Scrollable) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 custom-scrollbar bg-slate-50/30">
          {isLoading && comparison.allReconciledList.length === 0 ? (
            <div className="py-24 px-4 flex flex-col items-center justify-center animate-fade">
              {/* Multi-layered Pulsing & Rotating Glow Ring */}
              <div className="relative flex items-center justify-center mb-6">
                {/* Background ambient glow */}
                <div className="absolute w-24 h-24 rounded-full bg-emerald-500/10 animate-pulse"></div>

                {/* Outer dashed track */}
                <div className="w-20 h-20 rounded-full border-2 border-emerald-100 border-dashed animate-spin [animation-duration:10s]"></div>

                {/* Middle Gradient Rotating Spinner */}
                <div className="absolute inset-0 m-auto w-16 h-16 rounded-full border-[3px] border-transparent border-t-emerald-500 border-r-teal-500 animate-spin [animation-duration:1.2s]"></div>

                {/* Inner Reverse Spinner */}
                <div className="absolute inset-0 m-auto w-11 h-11 rounded-full border-2 border-transparent border-b-cyan-500 border-l-emerald-400 animate-spin [animation-duration:2s] [animation-direction:reverse]"></div>

                {/* Center Glowing Icon Orb */}
                <div className="absolute inset-0 m-auto w-9 h-9 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-lg shadow-emerald-500/30">
                  <Icon name="refresh-cw" size={15} className="animate-spin [animation-duration:3s]" />
                </div>
              </div>

              {/* Status Badge */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-bold mb-2 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                <span>Sinkronisasi BAST Mitra</span>
              </div>

              {/* Title & Description */}
              <h3 className="text-sm font-black text-slate-800 tracking-tight">
                Sinkronisasi Data BAST Mitra...
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-xs text-center font-medium">
                Mengambil data BAST hari ini dan merekonsiliasi dengan laporan petugas lapangan
              </p>

              {/* Sleek Gradient Shimmer Progress Bar */}
              <div className="w-52 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-4 relative">
                <div className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 rounded-full animate-pulse w-3/4"></div>
              </div>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="py-20 text-center text-slate-400 flex flex-col items-center">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 border ${
                filterStatus === 'UNBAST' || filterStatus === 'UNREPORTED'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  : 'bg-slate-100 border-slate-200 text-slate-400'
              }`}>
                <Icon
                  name={filterStatus === 'UNBAST' || filterStatus === 'UNREPORTED' ? 'check-circle-2' : 'inbox'}
                  size={22}
                />
              </div>
              <p className="text-sm font-semibold text-slate-600">
                {filterStatus === 'UNBAST'
                  ? 'Semua laporan petugas sudah terbit BAST di Web Partner'
                  : filterStatus === 'UNREPORTED'
                    ? 'Semua BAST Web Partner sudah dilaporkan oleh petugas lapangan'
                    : 'Tidak ada data ditemukan'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {filterStatus === 'UNBAST' || filterStatus === 'UNREPORTED'
                  ? 'Tidak ada selisih data pada kategori ini.'
                  : 'Coba sesuaikan filter pencarian atau tanggal.'}
              </p>
            </div>
          ) : (
            <>
              {/* TAMPILAN MOBILE: KARTU LIST COMPACT */}
              <div className="sm:hidden space-y-1.5">
                {filteredRows.map((row, idx) => {
                  const isUnbast = row.category === 'UNBAST';
                  const isUnreported = row.category === 'UNREPORTED';

                  return (
                    <div
                      key={row.idPelanggan || idx}
                      className={`p-2.5 rounded-xl border shadow-xs space-y-1.5 ${isUnbast
                          ? 'bg-amber-50/50 border-amber-200'
                          : isUnreported
                            ? 'bg-rose-50/40 border-rose-200'
                            : 'bg-white border-slate-200/80'
                        }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h4 className="text-xs font-bold text-slate-800 truncate leading-tight">
                              {row.namaPelanggan}
                            </h4>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono shrink-0 ${isUnbast
                                ? 'bg-amber-100 border border-amber-300 text-amber-900'
                                : 'bg-slate-100 border border-slate-200 text-slate-700'
                              }`}>
                              {row.idPelanggan}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="text-[8.5px] uppercase font-bold text-slate-400">
                              {row.stasiun}
                            </span>
                            {isUnbast && (
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-bold bg-amber-200/70 text-amber-800">
                                Report Saja
                              </span>
                            )}
                            {(row.isFasum || String(row.namaPelanggan || '').toUpperCase().includes('(FASUM)')) && (
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                                Fasum
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-mono text-slate-600 font-bold block leading-tight">
                            {isUnbast ? (row.jamReportLapangan || row.jam || '-') : (row.jamBast || row.jam || '-')}
                          </span>
                          <span className="text-[8px] text-slate-400">
                            {isUnbast ? 'Lapor Petugas' : 'BAST'}
                          </span>
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] gap-2">
                        {isUnbast ? (
                          <div className="flex items-center justify-between w-full">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold border border-amber-300">
                              <Icon name="clock" size={11} strokeWidth={2.25} />
                              <span>Belum BAST Partner</span>
                            </span>
                            <span className="text-slate-600 font-medium">
                              Oleh: <strong>{row.petugasLapangan}</strong>
                            </span>
                          </div>
                        ) : isUnreported ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 font-bold border border-rose-200">
                            <Icon name="alert-triangle" size={11} strokeWidth={2.25} />
                            <span>Belum Lapor Lapangan</span>
                          </span>
                        ) : (
                          <div className="flex items-center justify-between w-full">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                              <Icon name="check" size={11} strokeWidth={2.5} className="text-emerald-600" />
                              <span>{row.petugasLapangan}</span>
                            </span>
                            {row.jamReportLapangan && (
                              <span className="text-slate-400 text-[9px] tabular-nums">Lapor: {row.jamReportLapangan}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* TAMPILAN DESKTOP: TABEL */}
              <div className="hidden sm:block border border-slate-200/90 rounded-xl overflow-hidden shadow-xs bg-white">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-100/95 backdrop-blur-xs text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <th className="py-3 px-3.5 text-center w-12">No</th>
                      <th className="py-3 px-3.5">ID Pelanggan</th>
                      <th className="py-3 px-3.5">Nama Pelanggan</th>
                      <th className="py-3 px-3.5">Stasiun</th>
                      <th className="py-3 px-3.5 text-center">Waktu</th>
                      <th className="py-3 px-3.5">Status Rekonsiliasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {filteredRows.map((row, idx) => {
                      const isUnbast = row.category === 'UNBAST';
                      const isUnreported = row.category === 'UNREPORTED';

                      return (
                        <tr
                          key={row.idPelanggan || idx}
                          className={`transition-colors ${isUnbast
                              ? 'bg-amber-50/40 hover:bg-amber-50/80'
                              : isUnreported
                                ? 'bg-rose-50/30 hover:bg-rose-50/70'
                                : 'hover:bg-slate-50/80'
                            }`}
                        >
                          <td className="py-2.5 px-3.5 text-center text-slate-400 font-mono text-[11px]">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3.5 font-bold font-mono">
                            <span className={`px-2 py-0.5 rounded border ${isUnbast
                                ? 'bg-amber-100/80 border-amber-300 text-amber-950 font-bold'
                                : isUnreported
                                  ? 'bg-rose-100/70 border-rose-200 text-rose-950'
                                  : 'bg-slate-100 border-slate-200/70 text-slate-800'
                              }`}>
                              {row.idPelanggan}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 font-bold text-slate-800">
                            <div className="flex items-center gap-1.5">
                              <span>{row.namaPelanggan}</span>
                              {isUnbast && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-200/80 text-amber-800 border border-amber-300">
                                  Report Saja
                                </span>
                              )}
                              {(row.isFasum || String(row.namaPelanggan || '').toUpperCase().includes('(FASUM)')) && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                                  Fasum
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-600">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
                              {row.stasiun}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-center tabular-nums">
                            {isUnbast ? (
                              <div>
                                <span className="font-mono text-amber-800 text-[11px] font-bold">
                                  {row.jamReportLapangan || row.jam || '-'}
                                </span>
                                <span className="block text-[9px] text-amber-600 font-medium">Lapor Petugas</span>
                              </div>
                            ) : (
                              <div>
                                <span className="font-mono text-slate-600 text-[11px]">
                                  {row.jamBast || row.jam || '-'}
                                </span>
                                <span className="block text-[9px] text-slate-400">BAST Partner</span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5">
                            {isUnbast ? (
                              <div className="flex flex-col gap-0.5 items-start">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100/90 text-amber-900 border border-amber-300 text-[11px] font-bold shadow-2xs whitespace-nowrap">
                                  <Icon name="clock" size={12} strokeWidth={2.25} className="text-amber-700" />
                                  <span>Belum BAST di Web Partner</span>
                                </div>
                                <span className="text-[10px] text-slate-500 font-medium mt-0.5">
                                  Dilaporkan oleh <strong className="text-slate-800">{row.petugasLapangan}</strong>
                                </span>
                              </div>
                            ) : isUnreported ? (
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold whitespace-nowrap">
                                <Icon name="alert-triangle" size={12} strokeWidth={2.25} className="text-rose-600" />
                                <span>Belum Ada Laporan Petugas</span>
                              </div>
                            ) : (
                              <div className="flex flex-col gap-0.5 items-start">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold whitespace-nowrap">
                                  <Icon name="check" size={12} strokeWidth={2.5} className="text-emerald-600" />
                                  <span>Dilaporkan {row.petugasLapangan}</span>
                                </div>
                                {row.jamReportLapangan && (
                                  <span className="text-[9.5px] text-slate-400 ml-1 tabular-nums">
                                    {row.isCrossDate
                                      ? `Aktivasi kendala kemarin (${row.jamReportLapangan})`
                                      : `Lapor jam ${row.jamReportLapangan}`}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3 text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
            <Icon name="info" size={14} className="text-slate-400 shrink-0" />
            <span>
              Menampilkan <span className="font-bold text-slate-700">{filteredRows.length}</span> dari{' '}
              <span className="font-bold text-slate-700">{comparison.totalAll}</span> total pelanggan{' '}
              <span className="text-slate-400">({comparison.totalBast} BAST, {comparison.fieldTotal} Report Petugas)</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs shadow-sm transition-all cursor-pointer active:scale-95"
          >
            Tutup
          </button>
        </div>
    </MobileBottomSheet>
  );
}
