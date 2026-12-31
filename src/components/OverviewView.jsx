import React, { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip
} from 'recharts';
import Icon from './Icon';
import StatCard from './StatCard';
import ActivationCalendarTable from './ActivationCalendarTable';
import { standardizeDate, toProperCase, getGlobalStatusStr } from '../utils/customerHelpers.js';
import { isInitialChartAnimationActive } from '../utils';

const CustomTrendTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length > 0) {
    const data = payload[0].payload;
    let displayLabel = label;
    const parts = String(label).split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
      displayLabel = `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    }
    return (
      <div className="bg-white p-4 rounded-xl shadow-xl border border-slate-100 min-w-[200px]">
        <p className="font-bold text-slate-800 text-sm mb-1 border-b border-slate-50 pb-2">{displayLabel}</p>
        {data.dateRange && <p className="text-[11px] text-slate-500 mb-2 mt-1 font-medium">{data.dateRange}</p>}
        <div className="space-y-1.5 mt-2">
          {payload.find(p => p.dataKey === 'aktivasi') && (
            <p className="text-xs font-bold text-blue-600 flex justify-between gap-6"><span>Total Aktivasi Selesai</span> <span>{data.aktivasi === null ? '-' : data.aktivasi}</span></p>
          )}
          {payload.find(p => p.dataKey === 'average') && (
            <p className="text-xs font-bold text-slate-500 flex justify-between gap-6"><span>Average</span> <span>{Number(data.average).toFixed(1)}</span></p>
          )}
        </div>
      </div>
    );
  }
  return null;
};

function OfficerAchievementBoard({ data }) {
  // Menghitung total aktivasi per petugas secara otomatis dari data
  const achievements = useMemo(() => {
    const counts = {};
    (data || []).forEach(p => {
      // Di database pelanggan, kolom petugas aktivasi biasanya bernama 'petugasAktivasi'
      const nama = p.petugasAktivasi || p.petugas;

      // Karena data yang dioper (aktivasiList) sudah difilter status AKTIF, kita langsung hitung
      if (nama) {
        counts[nama] = (counts[nama] || 0) + 1;
      }
    });

    // Mengubah object menjadi array dan mengurutkan dari pencapaian terbanyak
    return Object.entries(counts)
      .map(([nama, total]) => ({ nama, total }))
      .sort((a, b) => b.total - a.total);
  }, [data]);

  // Sembunyikan jika tidak ada data aktivasi di rentang waktu tersebut
  if (achievements.length === 0) return null;

  return (
    <div className="mt-2 mb-6 bg-white rounded-xl border border-slate-200/80 overflow-hidden animate-fade">
      {/* Header Papan Capaian */}
      <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Icon name="award" size={18} className="text-amber-500 w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold text-slate-700 leading-tight truncate">Peringkat Capaian Aktivasi Petugas</h3>
        </div>
        <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider bg-white px-2.5 py-1 rounded-md border border-slate-200 shadow-2xs shrink-0 inline-flex items-center gap-1 whitespace-nowrap">
          <span>Total:</span>
          <strong className="text-blue-600">{achievements.reduce((acc, curr) => acc + curr.total, 0)}</strong>
          <span>Aktivasi</span>
        </span>
      </div>

      {/* Daftar Petugas */}
      <div className="p-3 sm:p-4 grid grid-cols-1 sm:flex gap-2 sm:gap-4 sm:overflow-x-auto custom-scrollbar">
        {achievements.map((item, idx) => {
          // Styling khusus untuk Top 3
          const isTop1 = idx === 0;
          const isTop2 = idx === 1;
          const isTop3 = idx === 2;

          return (
            <div key={item.nama} className={`flex items-center justify-between sm:justify-start gap-2.5 sm:gap-3 px-3 sm:px-4 py-2 sm:py-3 rounded-xl sm:shrink-0 sm:min-w-[170px] border transition-all hover:-translate-y-0.5 ${isTop1 ? 'bg-amber-50 border-amber-200' : isTop2 ? 'bg-slate-50 border-slate-300' : isTop3 ? 'bg-orange-50 border-orange-200' : 'bg-white border-slate-200/80 hover:border-slate-200'}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                {/* Lingkaran Angka/Medali */}
                <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-bold text-[10px] sm:text-xs shrink-0 ${isTop1 ? 'bg-amber-400 text-white shadow-inner' : isTop2 ? 'bg-slate-300 text-slate-700 shadow-inner' : isTop3 ? 'bg-orange-400 text-white shadow-inner' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                  {isTop1 ? '1' : isTop2 ? '2' : isTop3 ? '3' : idx + 1}
                </div>

                {/* Nama Petugas */}
                <div className={`text-xs font-bold truncate sm:max-w-[110px] ${isTop1 ? 'text-amber-900' : isTop2 ? 'text-slate-800' : isTop3 ? 'text-orange-900' : 'text-slate-700'}`} title={item.nama}>
                  {item.nama}
                </div>
              </div>

              {/* Total Capaian */}
              <div className="text-[10px] font-bold text-emerald-700 bg-white/80 px-2 py-0.5 rounded-md border border-emerald-200/60 shrink-0 whitespace-nowrap sm:hidden">
                {item.total} Pelanggan
              </div>
              <div className="hidden sm:block text-[10px] font-bold text-emerald-700 mt-0.5 bg-white/60 px-1.5 py-0.5 rounded">
                {item.total} Pelanggan
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ==========================================
// HALAMAN: OVERVIEW
// ==========================================
function OverviewView({ data, onGoToDatabase }) {
  const [timeFilter, setTimeFilter] = useState('minggu_ini');
  const [isTimeDropdownOpen, setIsTimeDropdownOpen] = useState(false);
  const [customMonth, setCustomMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [stationFilter, setStationFilter] = useState(''); // Filter Stasiun untuk Overview
  const [isStationDropdownOpen, setIsStationDropdownOpen] = useState(false);

  const [trendMode, setTrendMode] = useState('daily');
  const [activeTableTab, setActiveTableTab] = useState('aktivasi');
  const [currentPage, setCurrentPage] = useState(1);

  const [showAktivasiLine, setShowAktivasiLine] = useState(true);
  const [showAverageLine, setShowAverageLine] = useState(true);

  const ITEMS_PER_PAGE = 15;

  const timeOptions = [
    { value: 'semua', label: 'Semua Waktu' },
    { value: 'hari_ini', label: 'Hari Ini' },
    { value: 'kemarin', label: 'Kemarin' },
    { value: 'minggu_ini', label: 'Minggu Ini' },
    { value: 'bulan_ini', label: 'Bulan Ini' },
    { value: 'custom_bulan', label: 'Pilih Bulan...' },
    { value: 'custom_range', label: 'Rentang Tanggal...' }
  ];

  // Daftar stasiun unik dari tabel starlite_station_counts (dengan fallback data pelanggan & odp)
  const uniqueOverviewStations = useMemo(() => {
    let rawStations = [];
    if (data?.stationData && data.stationData.length > 0) {
      rawStations = data.stationData.map(s => s.stasiun).filter(Boolean);
    } else if (data?.pelangganData && data.pelangganData.length > 0) {
      rawStations = data.pelangganData.map(p => p.stasiun).filter(Boolean);
    } else if (data?.odpData && data.odpData.length > 0) {
      rawStations = data.odpData.map(o => o.stasiun).filter(Boolean);
    }

    const properStations = rawStations.map(st => toProperCase(st));
    return [...new Set(properStations)].sort();
  }, [data?.stationData, data?.pelangganData, data?.odpData]);

  // Reset halaman ke 1 setiap kali tab atau filter berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [timeFilter, customMonth, startDate, endDate, activeTableTab, stationFilter]);

  // Helper Tanggal & Minggu ISO
  const getLocalDateStr = (d) => {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  const getISOWeekNumber = (d) => {
    const date = new Date(d.getTime());
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
    const week1 = new Date(date.getFullYear(), 0, 4);
    return 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
  };

  const getWeekDateRange = (year, week) => {
    const d = new Date(year, 0, 4); // Tanggal 4 Jan selalu berada di minggu ke 1
    d.setDate(d.getDate() - (d.getDay() || 7) + 1 + (week - 1) * 7); // Geser ke hari Senin minggu tersebut
    const end = new Date(d);
    end.setDate(end.getDate() + 6); // Hari Minggu di minggu tersebut

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${d.getDate()} ${months[d.getMonth()]} - ${end.getDate()} ${months[end.getMonth()]} ${end.getFullYear()}`;
  };

  // Pre-indexing pelangganData sekali saja untuk Overview
  const indexedPelangganOverview = useMemo(() => {
    const list = data?.pelangganData || [];
    const len = list.length;
    const result = new Array(len);

    for (let i = 0; i < len; i++) {
      const item = list[i];
      const status = getGlobalStatusStr(item);
      const _isActive = ['AKTIF', 'SUSPEND', 'READY TO DISMANTLE', 'DISMANTLED', 'DONE'].includes(status) || status.includes('AKTIF');
      const _isWaiting = status === 'WAITING';
      const _tAkt = _isActive ? standardizeDate(item.tglAktivasi || item.timestampAktivasi) : '';
      const _st = String(item.stasiun || '').toLowerCase().trim();

      // Pre-kalkulasi kabel precon meter & kategori
      let strPrecon = String(item.kabelPrecon || '0').toLowerCase();
      let totalMeters = 0;
      let nums = strPrecon.match(/\d+/g);
      if (nums) {
        let vals = nums.map(Number).filter(n => n >= 10);
        if (vals.length > 0) totalMeters = vals.reduce((a, b) => a + b, 0);
      }
      const _kabelCategory = totalMeters <= 100 ? 'rendah' : totalMeters <= 150 ? 'sedang' : 'tinggi';

      item._kabelMeters = totalMeters;
      item._kabelCategory = _kabelCategory;
      item._tAktStd = _tAkt;

      result[i] = {
        raw: item,
        _st,
        _isActive,
        _isWaiting,
        _tAkt,
        _kabelCategory,
        _kabelMeters: totalMeters
      };
    }

    return result;
  }, [data?.pelangganData]);

  // 1. FILTER DATA BERDASARKAN WAKTU & STASIUN
  const { aktivasiList, outstandingList, filterRangeStr, startDateStr, endDateStr } = useMemo(() => {
    if (!indexedPelangganOverview || indexedPelangganOverview.length === 0) {
      return { aktivasiList: [], outstandingList: [], filterRangeStr: '', startDateStr: '', endDateStr: '' };
    }

    let start = '', end = '', rangeStr = '';
    const t = new Date();

    if (timeFilter === 'semua') {
      start = '';
      // Maksimal di bulan berjalan (akhir bulan berjalan) agar real & tidak menampilkan data aktivasi di bulan depan
      const lastDayOfCurrentMonth = new Date(t.getFullYear(), t.getMonth() + 1, 0);
      end = getLocalDateStr(lastDayOfCurrentMonth);
      rangeStr = 'Semua Waktu';
    } else if (timeFilter === 'hari_ini') {
      start = end = getLocalDateStr(t);
      rangeStr = 'Hari Ini';
    } else if (timeFilter === 'kemarin') {
      t.setDate(t.getDate() - 1);
      start = end = getLocalDateStr(t);
      rangeStr = 'Kemarin';
    } else if (timeFilter === 'minggu_ini') {
      const day = t.getDay();
      const diff = t.getDate() - day + (day === 0 ? -6 : 1);
      const firstDay = new Date(t.setDate(diff));
      start = getLocalDateStr(firstDay);
      end = getLocalDateStr(new Date(firstDay.valueOf() + 6 * 86400000));
      rangeStr = 'Minggu Ini';
    } else if (timeFilter === 'bulan_ini') {
      start = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-01';
      end = getLocalDateStr(new Date(t.getFullYear(), t.getMonth() + 1, 0));
      rangeStr = 'Bulan Ini';
    } else if (timeFilter === 'custom_bulan' && customMonth) {
      start = customMonth + '-01';
      const [y, m] = customMonth.split('-');
      end = getLocalDateStr(new Date(y, m, 0));
      rangeStr = `Bulan ${customMonth}`;
    } else if (timeFilter === 'custom_range') {
      start = startDate;
      end = endDate || '2099-12-31'; // jika end kosong, anggap tak terbatas
      rangeStr = `Rentang: ${startDate || '?'} s/d ${endDate || '?'}`;
    }

    const actList = [];
    const outList = [];
    const filterSt = stationFilter ? String(stationFilter).toLowerCase().trim() : '';

    for (let i = 0; i < indexedPelangganOverview.length; i++) {
      const p = indexedPelangganOverview[i];
      if (filterSt && p._st !== filterSt) continue;

      if (p._isActive) {
        const tAkt = p._tAkt;
        if (!tAkt) continue;
        let inRange = true;
        if (start && end) inRange = tAkt >= start && tAkt <= end;
        else if (end) inRange = tAkt <= end;
        else if (start) inRange = tAkt >= start;
        if (inRange) actList.push(p.raw);
      } else if (p._isWaiting) {
        outList.push(p.raw);
      }
    }

    // Urutkan dengan komparasi primitif (jauh lebih cepat daripada localeCompare pada ribuan objek)
    actList.sort((a, b) => {
      const dA = a._tAktStd || a.tglAktivasi || a.timestampAktivasi || a.tglIkr || '';
      const dB = b._tAktStd || b.tglAktivasi || b.timestampAktivasi || b.tglIkr || '';
      return dB > dA ? 1 : dB < dA ? -1 : 0;
    });
    outList.sort((a, b) => {
      const dA = a.tglIkr || ''; const dB = b.tglIkr || '';
      return dA > dB ? 1 : dA < dB ? -1 : 0;
    });

    return { aktivasiList: actList, outstandingList: outList, filterRangeStr: rangeStr, startDateStr: start, endDateStr: end };
  }, [indexedPelangganOverview, timeFilter, customMonth, startDate, endDate, stationFilter]);

  // --- LOGIKA TINGKAT KESULITAN DINAMIS (UPDATED: WEIGHTED AVERAGE & PRE-INDEXED) ---
  const difficultyStats = useMemo(() => {
    let rendah = 0, sedang = 0, tinggi = 0;

    for (let i = 0; i < aktivasiList.length; i++) {
      const cat = aktivasiList[i]._kabelCategory || 'rendah';
      if (cat === 'rendah') rendah++;
      else if (cat === 'sedang') sedang++;
      else tinggi++;
    }

    let dominant = "Belum ada progres";
    let color = "text-slate-400";
    let bg = "bg-slate-100";
    let icon = "minus";
    let averageScore = 0;

    if (aktivasiList.length > 0) {
      // Pendekatan Rata-Rata Terbobot (Weighted Average)
      // Rendah = 1 point, Sedang = 2 point, Tinggi = 3 point
      const totalAktivasi = rendah + sedang + tinggi;
      const totalScore = (rendah * 1) + (sedang * 2) + (tinggi * 3);
      averageScore = totalAktivasi > 0 ? (totalScore / totalAktivasi) : 0;

      if (averageScore > 2.3) {
        dominant = "Tinggi"; color = "text-rose-600"; bg = "bg-rose-50"; icon = "alert-octagon";
      } else if (averageScore >= 1.7) {
        dominant = "Sedang"; color = "text-amber-600"; bg = "bg-amber-50"; icon = "activity";
      } else {
        dominant = "Rendah"; color = "text-emerald-600"; bg = "bg-emerald-50"; icon = "check-circle";
      }
    }

    return { rendah, sedang, tinggi, dominant, color, bg, icon, averageScore };
  }, [aktivasiList]);

  // 2. KALKULASI DATA TREND PINTAR (Mode Harian, Mingguan, Bulanan)
  const trendData = useMemo(() => {
    if (!aktivasiList) return [];
    const map = {};

    const now = new Date();
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const todayStr = getLocalDateStr(now);
    const currentYearStr = String(now.getFullYear());

    // Jika mode harian dan kita punya rentang tanggal, pre-populate dengan nilai 0
    // agar grafik berbentuk garis bersambung (terutama untuk "Minggu Ini" atau "Bulan Ini")
    if (trendMode === 'daily' && startDateStr && endDateStr) {
      let current = new Date(startDateStr);
      const end = new Date(endDateStr);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      let limit = 0;
      while (current <= end && limit < 366) { // Batasi max 1 tahun biar tidak crash
        const y = current.getFullYear();
        const m = String(current.getMonth() + 1).padStart(2, '0');
        const d = String(current.getDate()).padStart(2, '0');
        const key = `${y}-${m}-${d}`;
        const label = `${d}/${m}/${y}`;

        // Masa depan di-set null agar garis tidak anjlok ke angka 0
        const isFuture = current > today;
        map[key] = { key, label, aktivasi: isFuture ? null : 0, dateRange: null };

        current.setDate(current.getDate() + 1);
        limit++;
      }
    }

    // Cache date range string untuk weekly agar tidak memanggil getWeekDateRange berulang
    const weekRangeCache = new Map();

    for (let i = 0; i < aktivasiList.length; i++) {
      const item = aktivasiList[i];
      let dateStr = item._tAktStd || standardizeDate(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
      if (!dateStr) continue; // Abaikan jika tidak ada valid date

      // Filter: Maksimal di bulan berjalan (tidak menampilkan data di masa depan / setelah bulan berjalan)
      const itemYearMonth = dateStr.substring(0, 7);
      if (itemYearMonth > currentYearMonth) continue;

      let key = '';
      let dateRangeStr = null;
      let label = '';

      // Pemetaan Sumbu-X
      if (trendMode === 'yearly') {
        key = dateStr.substring(0, 4); // YYYY
        if (key > currentYearStr) continue;
        label = key;
      } else if (trendMode === 'monthly') {
        key = itemYearMonth; // YYYY-MM
        const [y, m] = key.split('-');
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
        label = `${months[parseInt(m) - 1]} ${y}`;
      } else if (trendMode === 'weekly') {
        if (dateStr.substring(0, 10) > todayStr) continue;
        const d = new Date(dateStr);
        const weekNum = getISOWeekNumber(d);
        const year = d.getFullYear();
        key = `${year} - W${weekNum.toString().padStart(2, '0')}`;
        label = key;

        if (!weekRangeCache.has(key)) {
          weekRangeCache.set(key, getWeekDateRange(year, weekNum));
        }
        dateRangeStr = weekRangeCache.get(key);
      } else if (trendMode === 'daily') {
        key = dateStr.substring(0, 10); // YYYY-MM-DD
        if (key > todayStr) continue;
        const [y, m, d] = key.split('-');
        label = `${d}/${m}/${y}`;
      }

      if (!map[key]) {
        map[key] = { key, label, aktivasi: 0, dateRange: dateRangeStr };
      }

      map[key].aktivasi++;
    }

    // Urutkan rentang waktu secara kronologis (dari masa lalu ke masa kini)
    return Object.values(map)
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(({ key, ...rest }) => rest);
  }, [aktivasiList, trendMode, startDateStr, endDateStr]);

  const averageAktivasi = useMemo(() => {
    if (trendData.length === 0) return 0;
    const sum = trendData.reduce((acc, curr) => acc + curr.aktivasi, 0);
    return (sum / trendData.length).toFixed(1);
  }, [trendData]);

  // Menambahkan data rata-rata ke setiap titik untuk dirender sebagai garis di chart
  const finalTrendData = useMemo(() => {
    const avgNum = Number(averageAktivasi);
    return trendData.map(d => ({ ...d, average: avgNum }));
  }, [trendData, averageAktivasi]);

  // Teks dinamis stasiun
  const statStationText = stationFilter ? ` - ${toProperCase(stationFilter)}` : '';

  return (
    <div className="w-full space-y-6 page-enter pb-8">

      {/* HEADER & FILTER */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg shrink-0">
            <Icon name="calendar-days" size={20} />
          </div>
          <div>
            <h2 className="font-bold text-slate-800 text-sm sm:text-base">Filter Analisis Overview</h2>
            <p className="text-[10px] sm:text-xs text-slate-400">Pilih stasiun & rentang waktu</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-center w-full md:w-auto">

          {/* DROPDOWN FILTER STASIUN */}
          <div className="relative w-full sm:w-48 shrink-0 z-[60]">
            {isStationDropdownOpen && (
              <div className="fixed inset-0 z-[55]" onClick={() => setIsStationDropdownOpen(false)}></div>
            )}
            <div
              onClick={() => { setIsStationDropdownOpen(!isStationDropdownOpen); setIsTimeDropdownOpen(false); }}
              className={`w-full px-3 py-1.5 sm:py-2 bg-slate-50 border ${isStationDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-lg text-xs sm:text-sm font-semibold text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-100 relative z-[56] select-none`}
            >
              <div className="flex items-center gap-1.5 truncate">
                <Icon name="map-pin" size={14} className="text-slate-400 shrink-0 sm:w-4 sm:h-4 w-3.5 h-3.5" />
                <span className="truncate">{stationFilter || 'Semua Stasiun'}</span>
              </div>
              <Icon name={isStationDropdownOpen ? "chevron-up" : "chevron-down"} size={16} className="text-slate-400 shrink-0 ml-2 sm:w-4 sm:h-4 w-3.5 h-3.5" />
            </div>

            {isStationDropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-full bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-y-auto max-h-48">
                <div
                  onClick={() => { setStationFilter(''); setIsStationDropdownOpen(false); }}
                  className={`px-4 py-2 sm:py-2.5 text-[11px] sm:text-sm cursor-pointer transition-colors flex items-center ${stationFilter === '' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                >
                  Semua Stasiun
                  {stationFilter === '' && <Icon name="check" size={14} className="ml-auto sm:w-4 sm:h-4 w-3.5 h-3.5" />}
                </div>
                {uniqueOverviewStations.map((st, i) => (
                  <div
                    key={i}
                    onClick={() => { setStationFilter(st); setIsStationDropdownOpen(false); }}
                    className={`px-4 py-2 sm:py-2.5 text-[11px] sm:text-sm cursor-pointer transition-colors flex items-center ${stationFilter === st ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                  >
                    {st}
                    {stationFilter === st && <Icon name="check" size={14} className="ml-auto sm:w-4 sm:h-4 w-3.5 h-3.5" />}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* DROPDOWN FILTER WAKTU KUSTOM (BERANIMASI) */}
          <div className="relative w-full sm:w-48 shrink-0 z-[50]">
            {isTimeDropdownOpen && (
              <div className="fixed inset-0 z-[45]" onClick={() => setIsTimeDropdownOpen(false)}></div>
            )}
            <div
              onClick={() => { setIsTimeDropdownOpen(!isTimeDropdownOpen); setIsStationDropdownOpen(false); }}
              className={`w-full px-3 py-1.5 sm:py-2 bg-slate-50 border ${isTimeDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-lg text-xs sm:text-sm font-semibold text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-100 relative z-[46] select-none`}
            >
              <span className="truncate">{timeOptions.find(o => o.value === timeFilter)?.label}</span>
              <Icon name={isTimeDropdownOpen ? "chevron-up" : "chevron-down"} size={16} className="text-slate-400 shrink-0 ml-2 sm:w-4 sm:h-4 w-3.5 h-3.5" />
            </div>

            {isTimeDropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-full bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[50] animate-dropdown overflow-y-auto max-h-48">
                {timeOptions.map(opt => (
                  <div
                    key={opt.value}
                    onClick={() => { setTimeFilter(opt.value); setIsTimeDropdownOpen(false); }}
                    className={`px-4 py-2 sm:py-2.5 text-[11px] sm:text-sm cursor-pointer transition-colors flex items-center ${timeFilter === opt.value ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                  >
                    {opt.label}
                    {timeFilter === opt.value && <Icon name="check" size={14} className="ml-auto sm:w-4 sm:h-4 w-3.5 h-3.5" />}
                  </div>
                ))}
              </div>
            )}
          </div>

          {timeFilter === 'custom_bulan' && (
            <input
              type="month"
              value={customMonth}
              onChange={(e) => setCustomMonth(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 transition-colors z-[40]"
            />
          )}

          {timeFilter === 'custom_range' && (
            <div className="flex items-center gap-2 w-full sm:w-auto z-[40]">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 transition-colors"
              />
              <span className="text-slate-400 text-sm">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
          )}
        </div>
      </div>

      {/* STATS OVERVIEW - BERUBAH MENJADI 4 KOLOM DENGAN TINGKAT KESULITAN */}
      <div className="grid grid-cols-2 lg:grid-cols-4 auto-rows-fr gap-2.5 sm:gap-4 lg:gap-6">
        <StatCard title={`Total Aktivasi Selesai (${filterRangeStr})${statStationText}`} value={aktivasiList.length} icon="check-circle" bg="bg-blue-50" iconColor="text-blue-600" />
        <StatCard title={`Total Outstanding (Saat Ini)${statStationText}`} value={outstandingList.length} icon="clock" bg="bg-amber-50" iconColor="text-amber-600" onClick={() => onGoToDatabase && onGoToDatabase('WAITING', stationFilter)} />
        <StatCard title={`Rata-rata Aktivasi / ${trendMode === 'daily' ? 'Hari' : trendMode === 'monthly' ? 'Bulan' : trendMode === 'weekly' ? 'Minggu' : 'Tahun'}${statStationText}`} value={averageAktivasi} icon="trending-up" bg="bg-emerald-50" iconColor="text-emerald-600" />
        <StatCard
          title={`Tingkat Kesulitan`}
          infoTooltip={
            <div className="space-y-1 text-left">
              <p className="font-bold text-blue-300 mb-1.5 border-b border-slate-600 pb-1.5 text-xs">Sistem Rata-Rata Terbobot:</p>
              <p className="text-slate-300 mb-2 leading-relaxed">Dihitung dari rata-rata beban tarikan kabel harian (Rendah=1, Sedang=2, Tinggi=3).</p>
              <p><span className="text-emerald-400 font-bold inline-block w-12">Rendah:</span> &le; 100m</p>
              <p><span className="text-amber-400 font-bold inline-block w-12">Sedang:</span> &gt; 100m - 150m</p>
              <p><span className="text-rose-400 font-bold inline-block w-12">Tinggi:</span> &gt; 150m</p>
            </div>
          }
          value={
            difficultyStats.dominant === "Belum ada progres"
              ? <span className="text-[10px] sm:text-sm font-semibold text-slate-400">{difficultyStats.dominant}</span>
              : <span>{difficultyStats.dominant} <span className="text-[10px] sm:text-lg font-semibold text-slate-400 ml-1">/ {difficultyStats.averageScore.toFixed(1)}</span></span>
          }
          icon={difficultyStats.icon}
          bg={difficultyStats.bg}
          iconColor={difficultyStats.color}
        />
      </div>

      {/* TREND CHART */}
      <div className="bg-white p-4 sm:p-6 rounded-xl border border-slate-200/80 flex flex-col h-[320px] sm:h-[400px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
          <div>
            <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center gap-1.5 sm:gap-2 mb-2">
              <Icon name="trending-up" className="text-blue-500 sm:w-5 sm:h-5 w-4 h-4" size={20} />
              Trend Performa Aktivasi Keseluruhan
            </h2>
            {/* CUSTOM LEGEND: Aktivasi & Average */}
            <div className="flex items-center gap-6 mt-1">
              <div
                className="flex items-center cursor-pointer group"
                onClick={() => setShowAktivasiLine(!showAktivasiLine)}
              >
                <div className={`w-3 h-3 rounded-full mr-2 transition-all ${showAktivasiLine ? 'bg-blue-500' : 'bg-slate-300'}`}></div>
                <span className={`text-sm font-medium select-none transition-colors ${showAktivasiLine ? 'text-slate-700 group-hover:text-blue-600' : 'text-slate-400 line-through'}`}>Aktivasi</span>
              </div>
              <div
                className="flex items-center cursor-pointer group"
                onClick={() => setShowAverageLine(!showAverageLine)}
              >
                <div className={`w-4 border-t-2 border-dashed mr-2 transition-all ${showAverageLine ? 'border-slate-500' : 'border-slate-300'}`}></div>
                <span className={`text-sm font-medium select-none transition-colors ${showAverageLine ? 'text-slate-700 group-hover:text-slate-900' : 'text-slate-400 line-through'}`}>Average</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-4 sm:flex bg-slate-100 p-1 rounded-lg shrink-0 overflow-x-auto custom-scrollbar w-full sm:w-auto gap-1 sm:gap-0">
            <button onClick={() => setTrendMode('daily')} className={`px-1 sm:px-4 py-1.5 text-[10px] sm:text-xs font-bold rounded-md transition-all flex items-center justify-center ${trendMode === 'daily' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Harian</button>
            <button onClick={() => setTrendMode('weekly')} className={`px-1 sm:px-4 py-1.5 text-[10px] sm:text-xs font-bold rounded-md transition-all flex items-center justify-center ${trendMode === 'weekly' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Mingguan</button>
            <button onClick={() => setTrendMode('monthly')} className={`px-1 sm:px-4 py-1.5 text-[10px] sm:text-xs font-bold rounded-md transition-all flex items-center justify-center ${trendMode === 'monthly' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Bulanan</button>
            <button onClick={() => setTrendMode('yearly')} className={`px-1 sm:px-4 py-1.5 text-[10px] sm:text-xs font-bold rounded-md transition-all flex items-center justify-center ${trendMode === 'yearly' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Tahunan</button>
          </div>
        </div>

        <div className="flex-1 w-full h-full">
          {finalTrendData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={10} minHeight={150} debounce={50}>
              <LineChart data={finalTrendData} margin={{ top: 25, right: window.innerWidth < 640 ? 15 : 30, left: window.innerWidth < 640 ? -25 : 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: window.innerWidth < 640 ? 8 : 12 }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: window.innerWidth < 640 ? 9 : 12 }} width={window.innerWidth < 640 ? 25 : 40} />
                <Tooltip content={<CustomTrendTooltip />} />

                {/* GARIS AVERAGE */}
                {showAverageLine && (
                  <Line
                    type="monotone"
                    dataKey="average"
                    name="Average"
                    stroke="#64748b"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                )}

                {/* GARIS AKTIVASI */}
                {showAktivasiLine && (
                  <Line
                    type="monotone"
                    dataKey="aktivasi"
                    name="Aktivasi Selesai"
                    stroke="#3b82f6"
                    strokeWidth={3}
                    dot={{ r: 4, strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    isAnimationActive={isInitialChartAnimationActive()}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-300">
              <Icon name="bar-chart-2" size={40} className="mb-2 opacity-20" />
              <p className="text-sm font-medium">Data trend belum tersedia</p>
            </div>
          )}
        </div>
      </div>

      {/* --- KALENDER AKTIVASI & DISMANTLE PER STASIUN (WADU S/D KRENGSENG) --- */}
      <ActivationCalendarTable pelangganData={data.pelangganData} woDispatchData={data.woDispatchData} onGoToDatabase={onGoToDatabase} />

      {/* --- MENAMPILKAN PAPAN PERINGKAT DI SINI --- */}
      <OfficerAchievementBoard data={aktivasiList} />

      {/* TABEL DATA (AKTIVASI & OUTSTANDING) */}
      <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden flex flex-col">
        <div className="flex border-b border-slate-100">
          <button
            onClick={() => setActiveTableTab('aktivasi')}
            className={`flex-1 py-3 sm:py-4 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${activeTableTab === 'aktivasi' ? 'bg-blue-50/50 text-blue-700 border-b-2 border-blue-600' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            <Icon name="check-circle" size={16} className="sm:w-4 sm:h-4 w-3.5 h-3.5" /> Data Aktivasi
          </button>
          <button
            onClick={() => setActiveTableTab('outstanding')}
            className={`flex-1 py-3 sm:py-4 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${activeTableTab === 'outstanding' ? 'bg-amber-50/50 text-amber-700 border-b-2 border-amber-500' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            <Icon name="clock" size={16} className="sm:w-4 sm:h-4 w-3.5 h-3.5" /> Data Outstanding
          </button>
        </div>

        {/* Mobile Card List */}
        <div className="sm:hidden divide-y divide-slate-100">
          {(() => {
            const currentListData = activeTableTab === 'aktivasi' ? aktivasiList : outstandingList;
            const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
            const paginatedData = currentListData.slice(startIndex, startIndex + ITEMS_PER_PAGE);

            if (paginatedData.length === 0) {
              return (
                <div className="px-4 py-10 text-center text-slate-400 text-xs font-medium">
                  Tidak ada data untuk rentang waktu/stasiun ini.
                </div>
              );
            }

            return paginatedData.map((item, idx) => (
              <div key={idx} className="p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-slate-800 text-xs truncate">{item.namaPelanggan || 'Tanpa Nama'}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono font-bold text-[10px] shrink-0">
                      {item.idPelanggan || '-'}
                    </span>
                  </div>
                  {activeTableTab === 'aktivasi' ? (
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-emerald-100 text-emerald-700 border border-emerald-200 shrink-0">
                      AKTIF
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-amber-100 text-amber-700 border border-amber-200 shrink-0">
                      WAITING
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700">{toProperCase(item.stasiun) || '-'}</span>
                    {activeTableTab === 'aktivasi' && (
                      <span>{item._tAktStd || (item.tglAktivasi ? String(item.tglAktivasi).split('T')[0] : '-')}</span>
                    )}
                    {activeTableTab === 'aktivasi' && (item._kabelMeters || 0) > 0 && (
                      <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-bold border border-slate-200">
                        {item._kabelMeters}m
                      </span>
                    )}
                  </div>
                  {activeTableTab === 'aktivasi' && (
                    <span className="px-1.5 py-0.5 rounded font-bold bg-blue-50 text-blue-700 truncate max-w-[140px]">
                      {item.petugasAktivasi || '-'}
                    </span>
                  )}
                </div>
              </div>
            ));
          })()}
        </div>

        {/* Desktop Table */}
        <div className="hidden sm:block overflow-x-auto min-h-[300px]">
          <table className="w-full text-[10px] sm:text-sm text-left whitespace-nowrap min-w-[700px] sm:min-w-0">
            <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 text-[8px] sm:text-xs">
              <tr>
                <th className="px-3 py-2.5 sm:px-6 sm:py-4">ID PELANGGAN</th>
                <th className="px-3 py-2.5 sm:px-6 sm:py-4">NAMA PELANGGAN</th>
                <th className="px-3 py-2.5 sm:px-6 sm:py-4">STASIUN</th>
                {activeTableTab === 'aktivasi' && <th className="px-3 py-2.5 sm:px-6 sm:py-4">TANGGAL AKTIVASI</th>}
                {activeTableTab === 'aktivasi' && <th className="px-3 py-2.5 sm:px-6 sm:py-4 text-center">KABEL</th>}
                {activeTableTab === 'aktivasi' && <th className="px-3 py-2.5 sm:px-6 sm:py-4">PETUGAS</th>}
                <th className="px-3 py-2.5 sm:px-6 sm:py-4">STATUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(() => {
                const currentListData = activeTableTab === 'aktivasi' ? aktivasiList : outstandingList;
                const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
                const paginatedData = currentListData.slice(startIndex, startIndex + ITEMS_PER_PAGE);

                if (paginatedData.length === 0) {
                  return (
                    <tr>
                      <td colSpan={activeTableTab === 'aktivasi' ? "7" : "4"} className="px-6 py-12 text-center text-slate-400">
                        <p className="font-medium">Tidak ada data untuk rentang waktu/stasiun ini.</p>
                      </td>
                    </tr>
                  );
                }

                return paginatedData.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3 font-semibold text-slate-700">{item.idPelanggan || '-'}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3 font-bold text-slate-800 truncate max-w-[150px] sm:max-w-[200px]" title={item.namaPelanggan}>{item.namaPelanggan || 'Tanpa Nama'}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3 text-slate-600 font-medium">{toProperCase(item.stasiun) || '-'}</td>

                    {activeTableTab === 'aktivasi' && (
                      <>
                        <td className="px-3 py-2.5 sm:px-6 sm:py-3 text-slate-500">
                          {item._tAktStd || (item.tglAktivasi ? String(item.tglAktivasi).split('T')[0] : '-')}
                        </td>
                        <td className="px-3 py-2.5 sm:px-6 sm:py-3 text-center">
                          {(item._kabelMeters || 0) > 0 ? (
                            <span className="px-1.5 py-0.5 sm:px-2 sm:py-1 bg-slate-100 text-slate-600 rounded text-[9px] sm:text-xs font-bold border border-slate-200">
                              {item._kabelMeters}m
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 sm:px-6 sm:py-3">
                          <span className="px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded text-[9px] sm:text-xs font-bold bg-blue-50 text-blue-700">
                            {item.petugasAktivasi || '-'}
                          </span>
                        </td>
                      </>
                    )}

                    <td className="px-3 py-2.5 sm:px-6 sm:py-3">
                      {activeTableTab === 'aktivasi' ? (
                        <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-full text-[8px] sm:text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 border border-emerald-200">
                          AKTIF
                        </span>
                      ) : (
                        <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-full text-[8px] sm:text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-700 border border-amber-200">
                          WAITING
                        </span>
                      )}
                    </td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>

        {/* PAGINATION UI */}
        <div className="px-3 sm:px-4 py-2.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between sm:justify-start text-[11px] sm:text-xs text-slate-500 gap-2 sm:gap-2.5">
          {(() => {
            const currentListData = activeTableTab === 'aktivasi' ? aktivasiList : outstandingList;
            const totalPages = Math.ceil(currentListData.length / ITEMS_PER_PAGE);
            const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;

            return (
              <>
                <span className="bg-white px-2.5 py-1 rounded border border-slate-200 text-slate-600 tabular-nums">
                  <strong className="text-slate-800">{currentListData.length > 0 ? startIndex + 1 : 0}-{Math.min(startIndex + ITEMS_PER_PAGE, currentListData.length)}</strong> dari <strong className="text-slate-800">{currentListData.length}</strong>
                  <span className="mx-1.5 text-slate-300">|</span>
                  Hal <strong className="text-slate-800">{currentPage}</strong> / {totalPages || 1}
                </span>
                <div className="flex gap-1 items-center">
                  <button
                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                    className="px-2.5 sm:px-3 py-1 border border-slate-200 bg-white rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all font-semibold"
                  >
                    Prev
                  </button>
                  <button
                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="px-2.5 sm:px-3 py-1 border border-slate-200 bg-white rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all font-semibold"
                  >
                    Next
                  </button>
                </div>
              </>
            );
          })()}
        </div>
      </div>

    </div>
  );
}

export { OfficerAchievementBoard, OverviewView };
export default OverviewView;
