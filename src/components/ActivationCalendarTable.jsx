import React, { useState, useMemo, useRef, useEffect } from 'react';
import XLSX from 'xlsx-js-style';
import MobileBottomSheet from './MobileBottomSheet';
import { toProperCase, getGlobalStatusStr, getCustomerDismantleDate } from '../utils';

import Icon from './Icon';

// Urutan stasiun spesifik jalur operasional dari Wadu ke Krengseng
const STATIONS_ORDER = [
  'Wadu',
  'Randublatung',
  'Sulur',
  'Kradenan',
  'Brumbung',
  'Alastua',
  'Semarang Tawang',
  'Kaliwungu',
  'Kalibodri',
  'Weleri',
  'Krengseng'
];

// Helper normalisasi nama stasiun
const normalizeStation = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim().toUpperCase();
  if (s.includes('WADU')) return 'Wadu';
  if (s.includes('RANDUBLATUNG')) return 'Randublatung';
  if (s.includes('SULUR')) return 'Sulur';
  if (s.includes('KRADENAN')) return 'Kradenan';
  if (s.includes('BRUMBUNG')) return 'Brumbung';
  if (s.includes('ALASTUA')) return 'Alastua';
  if (s.includes('TAWANG')) return 'Semarang Tawang';
  if (s.includes('KALIWUNGU')) return 'Kaliwungu';
  if (s.includes('KALIBODRI')) return 'Kalibodri';
  if (s.includes('WELERI')) return 'Weleri';
  if (s.includes('KRENGSENG')) return 'Krengseng';
  return toProperCase(raw);
};

// Helper standardisasi format tanggal YYYY-MM-DD
const standardizeDate = (dateStr) => {
  if (!dateStr) return '';
  let str = String(dateStr).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';

  // 1. Check ISO timestamp with timezone (T and Z or + offset)
  if (str.includes('T') && (str.endsWith('Z') || str.includes('+') || str.includes('-0') || str.includes('+0'))) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
      } catch (_e) { }
    }
  }

  // 2. Extract date part: split on comma, T, or space, and remove trailing punctuation
  let datePart = str.split(',')[0].trim().split(/[T ]/)[0].trim().replace(/[,;]+$/, '');

  // Check YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return datePart;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy4 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy4) {
    const day = dmy4[1].padStart(2, '0');
    const month = dmy4[2].padStart(2, '0');
    const year = dmy4[3];
    return `${year}-${month}-${day}`;
  }

  // DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year, e.g. 13-10-26 -> 2026-10-13)
  const dmy2 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (dmy2) {
    const day = dmy2[1].padStart(2, '0');
    const month = dmy2[2].padStart(2, '0');
    const year = `20${dmy2[3]}`;
    return `${year}-${month}-${day}`;
  }

  // YYYY/MM/DD or YYYY.MM.DD
  const ymd4 = datePart.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (ymd4) {
    const year = ymd4[1];
    const month = ymd4[2].padStart(2, '0');
    const day = ymd4[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // Fallback: try Date parsing
  try {
    const d = new Date(datePart);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
    }
  } catch (_e) { }

  return datePart;
};

// Cek apakah pelanggan pernah/sudah aktivasi (historis aktivasi: Aktif, Suspend, Ready To Dismantle, Dismantled)
const isCustomerActive = (item) => {
  const status = getGlobalStatusStr(item);
  if (['AKTIF', 'SUSPEND', 'READY TO DISMANTLE', 'DISMANTLED', 'DONE'].includes(status) || status.includes('AKTIF')) return true;
  const akt = String(item.aktivasi || item.statusAktivasi || '').toLowerCase();
  return akt.includes('sudah') || akt === 'aktif';
};

// Cek apakah pelanggan sudah dismantled
const isCustomerDismantled = (item) => {
  const akt = String(item?.aktivasi || item?.statusAktivasi || item?.status_aktivasi || '').trim().toUpperCase();
  if (akt === 'DISMANTLED' || akt === 'DISMANTLE') return true;
  return getGlobalStatusStr(item) === 'DISMANTLED';
};

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export default function ActivationCalendarTable({ pelangganData = [], woDispatchData = [], onGoToDatabase }) {
  const [calendarMode, setCalendarMode] = useState('aktivasi'); // 'aktivasi' | 'dismantle'
  const isDismantleMode = calendarMode === 'dismantle';
  const [currentYear, setCurrentYear] = useState(() => new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState(() => new Date().getMonth()); // 0-11
  const [selectedCell, setSelectedCell] = useState(null); // Modal detail sel
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileViewMode, setMobileViewMode] = useState('calendar'); // 'calendar' | 'summary'
  const [mobileSelectedDate, setMobileSelectedDate] = useState(() => {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  });

  // Navigasi bulan
  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const handleTodayMonth = () => {
    const today = new Date();
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
  };

  // Jumlah hari dalam bulan terpilih
  const daysInMonth = useMemo(() => {
    return new Date(currentYear, currentMonth + 1, 0).getDate();
  }, [currentYear, currentMonth]);

  // String tanggal hari ini (YYYY-MM-DD)
  const todayStr = useMemo(() => {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }, []);


  // Daftar hari dalam bulan terpilih
  const daysList = useMemo(() => {
    const days = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(currentYear, currentMonth, d);
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayOfWeek = dateObj.getDay();
      days.push({
        day: d,
        dateStr,
        dayName: DAY_NAMES[dayOfWeek],
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
        isSunday: dayOfWeek === 0,
        isSaturday: dayOfWeek === 6,
        isToday: dateStr === todayStr
      });
    }
    return days;
  }, [currentYear, currentMonth, daysInMonth, todayStr]);

  // Pre-index pelanggan aktif sekali saja (hindari looping 12.670 data & date parsing saat ganti bulan kalender)
  const stationsSet = useMemo(() => new Set(STATIONS_ORDER), []);

  const preIndexedActiveCustomers = useMemo(() => {
    const result = [];
    (pelangganData || []).forEach(item => {
      if (!isCustomerActive(item)) return;
      const tAkt = standardizeDate(item.tglAktivasi);
      if (!tAkt) return;

      const st = normalizeStation(item.stasiun);
      if (!stationsSet.has(st)) return;

      result.push({
        raw: item,
        tDate: tAkt,
        monthPrefix: tAkt.slice(0, 7),
        st
      });
    });
    return result;
  }, [pelangganData, stationsSet]);

  const preIndexedDismantledCustomers = useMemo(() => {
    const result = [];
    (pelangganData || []).forEach(item => {
      if (!isCustomerDismantled(item)) return;
      const rawDis = getCustomerDismantleDate(item);
      const tDis = standardizeDate(rawDis);
      if (!tDis) return;

      const st = normalizeStation(item.stasiun);
      if (!stationsSet.has(st)) return;

      result.push({
        raw: item,
        tDate: tDis,
        monthPrefix: tDis.slice(0, 7),
        st
      });
    });
    return result;
  }, [pelangganData, stationsSet]);

  const dismantlePetugasMap = useMemo(() => {
    const map = new Map();
    (woDispatchData || []).forEach(w => {
      if (!w) return;
      const tipe = String(w.tipe_wo || w.tipeWo || '').toUpperCase();
      if (!tipe.includes('DISMANTLE')) return;
      const id = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
      if (!id) return;
      const rawPetugas = String(w.petugas || w.petugas_username || '').replace(/^@+/, '').trim();
      if (!rawPetugas || rawPetugas === '-') return;
      const isDone = String(w.status_wo || '').toUpperCase() === 'DONE';
      const existing = map.get(id);
      if (!existing || (isDone && !existing.isDone)) {
        map.set(id, { name: rawPetugas, isDone });
      }
    });
    return map;
  }, [woDispatchData]);

  const getDismantlePetugas = (cust) => {
    const idUpper = String(cust?.idPelanggan || '').trim().toUpperCase();
    const fromDispatch = idUpper ? dismantlePetugasMap.get(idUpper)?.name : '';
    if (fromDispatch) return fromDispatch;
    const woStr = String(cust?.woDismantle || '');
    const m = woStr.match(/Teknisi:\s*([^|\n]+)/i);
    if (m && m[1] && m[1].trim() !== '-') return m[1].trim();
    return String(cust?.petugasDismantle || '').replace(/^@+/, '').trim();
  };

  const activeIndexedCustomers = isDismantleMode ? preIndexedDismantledCustomers : preIndexedActiveCustomers;

  // Kalkulasi matriks per stasiun per tanggal (O(M) di mana M hanya data pada bulan berjalan)
  const { matrixData, stationTotals, dailyTotals, grandTotal, maxCellCount } = useMemo(() => {
    const matrix = {};
    const stTotals = {};
    STATIONS_ORDER.forEach(st => {
      matrix[st] = {};
      stTotals[st] = 0;
      daysList.forEach(d => {
        matrix[st][d.dateStr] = [];
      });
    });

    const dayTotals = {};
    daysList.forEach(d => {
      dayTotals[d.dateStr] = 0;
    });

    let totalAll = 0;
    let maxCell = 0;

    const targetMonthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

    for (let i = 0; i < activeIndexedCustomers.length; i++) {
      const item = activeIndexedCustomers[i];
      if (item.monthPrefix !== targetMonthPrefix) continue;

      const st = item.st;
      const tDate = item.tDate;

      if (matrix[st] && matrix[st][tDate]) {
        matrix[st][tDate].push(item.raw);
        stTotals[st] = (stTotals[st] || 0) + 1;
        dayTotals[tDate] = (dayTotals[tDate] || 0) + 1;
        totalAll++;

        if (matrix[st][tDate].length > maxCell) {
          maxCell = matrix[st][tDate].length;
        }
      }
    }

    return {
      matrixData: matrix,
      stationTotals: stTotals,
      dailyTotals: dayTotals,
      grandTotal: totalAll,
      maxCellCount: maxCell
    };
  }, [activeIndexedCustomers, daysList, currentYear, currentMonth]);

  // Sinkronkan tanggal terpilih mobile saat bulan/tahun diganti
  useEffect(() => {
    const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-`;
    if (mobileSelectedDate.startsWith(monthPrefix)) return;
    if (todayStr.startsWith(monthPrefix)) {
      setMobileSelectedDate(todayStr);
      return;
    }
    const latestActiveDay = [...daysList].reverse().find(d => (dailyTotals[d.dateStr] || 0) > 0);
    setMobileSelectedDate(latestActiveDay ? latestActiveDay.dateStr : (daysList[0]?.dateStr || ''));
  }, [currentYear, currentMonth, daysList, dailyTotals, todayStr, mobileSelectedDate]);

  // Kalkulasi data visualisasi grafik batang samar pada background tabel
  const bgChartData = useMemo(() => {
    const STATION_COL_W = 170;
    const DAY_COL_W = 42;
    const TOTAL_COL_W = 70;
    const totalTableWidth = STATION_COL_W + (daysList.length * DAY_COL_W) + TOTAL_COL_W;

    const HEADER_H = 44;
    const BODY_ROW_H = 36;
    const BODY_TOTAL_H = STATIONS_ORDER.length * BODY_ROW_H; // 11 * 36 = 396px
    const yBaseline = HEADER_H + BODY_TOTAL_H; // 440px
    const maxBarHeight = 330; // menyisakan ruang ~66px di atas

    const values = Object.values(dailyTotals);
    const maxDaily = Math.max(...values, 1);

    const bars = [];

    daysList.forEach((d, idx) => {
      const count = dailyTotals[d.dateStr] || 0;
      const xLeft = STATION_COL_W + (idx * DAY_COL_W);
      const xCenter = xLeft + (DAY_COL_W / 2);
      const barWidth = 28;
      const barX = xCenter - (barWidth / 2);

      const ratio = count / maxDaily;
      const barHeight = Math.round(ratio * maxBarHeight);
      const barY = yBaseline - barHeight;

      bars.push({
        day: d.day,
        dateStr: d.dateStr,
        count,
        ratio,
        barX,
        barY,
        barWidth,
        barHeight,
        xCenter,
        isToday: d.isToday,
        isWeekend: d.isWeekend
      });
    });

    return {
      totalTableWidth,
      yBaseline,
      bars,
      maxDaily
    };
  }, [daysList, dailyTotals]);

  // Ekspor Matriks ke Excel
  const handleExportExcel = () => {
    try {
      const headerRow = ['STASIUN', ...daysList.map(d => `${d.day} (${d.dayName})`), 'TOTAL'];
      const rows = [];

      STATIONS_ORDER.forEach(st => {
        const rowData = [st];
        daysList.forEach(d => {
          const count = (matrixData[st]?.[d.dateStr] || []).length;
          rowData.push(count === 0 ? '' : count);
        });
        rowData.push(stationTotals[st] || 0);
        rows.push(rowData);
      });

      // Total Harian
      const totalRow = ['TOTAL HARIAN'];
      daysList.forEach(d => {
        const count = dailyTotals[d.dateStr] || 0;
        totalRow.push(count === 0 ? '' : count);
      });
      totalRow.push(grandTotal);
      rows.push(totalRow);

      const wsData = [headerRow, ...rows];
      const ws = XLSX.utils.aoa_to_sheet(wsData);

      // Auto width
      ws['!cols'] = [{ wch: 18 }, ...daysList.map(() => ({ wch: 6 })), { wch: 10 }];

      const wb = XLSX.utils.book_new();
      const sheetPrefix = isDismantleMode ? 'Dismantle' : 'Aktivasi';
      XLSX.utils.book_append_sheet(wb, ws, `${sheetPrefix} ${MONTH_NAMES[currentMonth]}`);

      const filePrefix = isDismantleMode ? 'Rekap_Dismantle_ONT' : 'Rekap_Aktivasi';
      const fileName = `${filePrefix}_${MONTH_NAMES[currentMonth]}_${currentYear}.xlsx`;
      XLSX.writeFile(wb, fileName);
    } catch (err) {
      console.error('Gagal export excel:', err);
      alert('Gagal mengekspor data ke Excel.');
    }
  };

  // Helper pewarnaan cell badge aktivasi / dismantle
  const getBadgeStyle = (count) => {
    if (count === 0) return '';
    if (isDismantleMode) {
      if (count <= 2) {
        return 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 hover:border-slate-300 font-bold';
      }
      if (count <= 5) {
        return 'bg-slate-300/80 text-slate-800 border border-slate-400/70 hover:bg-slate-300 font-bold';
      }
      return 'bg-slate-700 text-white font-black shadow-xs hover:bg-slate-800';
    }
    if (count <= 2) {
      return 'bg-blue-50 text-blue-700 border border-blue-200/90 hover:bg-blue-100 hover:border-blue-300 font-bold';
    }
    if (count <= 5) {
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200/90 hover:bg-emerald-100 hover:border-emerald-300 font-bold';
    }
    return 'bg-emerald-600 text-white font-black shadow-xs hover:bg-emerald-700';
  };

  // Kalkulasi total kabel precon untuk modal
  const totalCableMeters = useMemo(() => {
    if (!selectedCell || !selectedCell.items) return 0;
    let total = 0;
    selectedCell.items.forEach(item => {
      let str = String(item.kabelPrecon || '0').toLowerCase();
      let nums = str.match(/\d+/g);
      if (nums) {
        let vals = nums.map(Number).filter(n => n >= 10);
        if (vals.length > 0) {
          total += vals.reduce((a, b) => a + b, 0);
        }
      }
    });
    return total;
  }, [selectedCell]);

  // Kunci scroll halaman saat modal rincian terbuka dan tangani tombol Escape
  useEffect(() => {
    if (selectedCell) {
      const prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      // Pastikan container scrollable latar belakang utama terkunci
      const scrollContainers = document.querySelectorAll('.overflow-auto, .overflow-y-auto');
      const savedStyles = [];
      scrollContainers.forEach(el => {
        if (!el.closest('.animate-modal')) {
          savedStyles.push({ el, overflow: el.style.overflow });
          el.style.overflow = 'hidden';
        }
      });

      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          setSelectedCell(null);
          setSearchQuery('');
        }
      };
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        document.body.style.overflow = prevBodyOverflow || 'auto';
        savedStyles.forEach(({ el, overflow }) => {
          el.style.overflow = overflow;
        });
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [selectedCell]);

  // Filter pencarian di dalam modal
  const filteredModalItems = useMemo(() => {
    if (!selectedCell || !selectedCell.items) return [];
    if (!searchQuery) return selectedCell.items;
    const q = searchQuery.toLowerCase().trim();
    return selectedCell.items.filter(cust => {
      const ptgDis = isDismantleMode ? getDismantlePetugas(cust) : '';
      return (
        String(cust.idPelanggan || '').toLowerCase().includes(q) ||
        String(cust.namaPelanggan || '').toLowerCase().includes(q) ||
        String(cust.petugasAktivasi || '').toLowerCase().includes(q) ||
        String(cust.petugasIkr || '').toLowerCase().includes(q) ||
        String(ptgDis || '').toLowerCase().includes(q) ||
        String(cust.odpAktual || '').toLowerCase().includes(q) ||
        String(cust.alamat || '').toLowerCase().includes(q) ||
        String(cust.reasonDismantle || cust.reason_dismantle || '').toLowerCase().includes(q) ||
        String(cust.kabelPrecon || '').toLowerCase().includes(q)
      );
    });
  }, [selectedCell, searchQuery, isDismantleMode, dismantlePetugasMap]);

  // Ekspor rincian tanggal tersebut ke Excel
  const handleExportModalExcel = () => {
    if (!selectedCell || !selectedCell.items || !selectedCell.items.length) return;
    try {
      const cellDate = selectedCell.date || selectedCell.dateStr || '';
      const cleanStation = String(selectedCell.station).replace(/[^a-zA-Z0-9]/g, '_');
      if (isDismantleMode) {
        const headers = ['NO', 'ID PELANGGAN', 'NAMA PELANGGAN', 'STASIUN', 'TANGGAL DISMANTLE', 'ODP', 'ALASAN / CATATAN', 'ALAMAT', 'PETUGAS DISMANTLE', 'STATUS'];
        const rows = selectedCell.items.map((cust, idx) => [
          idx + 1,
          cust.idPelanggan || '-',
          cust.namaPelanggan || 'Tanpa Nama',
          selectedCell.station,
          cellDate,
          cust.odpAktual || '-',
          cust.reasonDismantle || cust.reason_dismantle || '-',
          cust.alamat || '-',
          getDismantlePetugas(cust) || '-',
          'DISMANTLED'
        ]);
        const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        ws['!cols'] = [{ wch: 6 }, { wch: 15 }, { wch: 25 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 28 }, { wch: 35 }, { wch: 22 }, { wch: 14 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Rincian Dismantle');
        XLSX.writeFile(wb, `Rincian_Dismantle_${cleanStation}_${cellDate}.xlsx`);
      } else {
        const headers = ['NO', 'ID PELANGGAN', 'NAMA PELANGGAN', 'STASIUN', 'TANGGAL AKTIVASI', 'ODP', 'KABEL PRECON', 'ALAMAT', 'PETUGAS AKTIVASI', 'STATUS'];
        const rows = selectedCell.items.map((cust, idx) => [
          idx + 1,
          cust.idPelanggan || '-',
          cust.namaPelanggan || 'Tanpa Nama',
          selectedCell.station,
          cellDate,
          cust.odpAktual || '-',
          cust.kabelPrecon || '-',
          cust.alamat || '-',
          cust.petugasAktivasi ? `@${String(cust.petugasAktivasi).replace(/^@/, '')}` : '-',
          'AKTIF'
        ]);
        const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        ws['!cols'] = [{ wch: 6 }, { wch: 15 }, { wch: 25 }, { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 14 }, { wch: 35 }, { wch: 20 }, { wch: 12 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Rincian Aktivasi');
        XLSX.writeFile(wb, `Rincian_Aktivasi_${cleanStation}_${cellDate}.xlsx`);
      }
    } catch (err) {
      console.error('Gagal export excel modal:', err);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden flex flex-col mb-6">
      {/* HEADER CARD KALENDER */}
      <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 shadow-xs transition-colors ${isDismantleMode ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-blue-50 border-blue-100 text-blue-600'}`}>
            <Icon name={isDismantleMode ? 'x-circle' : 'calendar'} size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-800 tracking-tight truncate">
                {isDismantleMode ? 'Rekap Dismantle ONT Harian per Stasiun' : 'Rekap Aktivasi Harian per Stasiun'}
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border shrink-0 ${isDismantleMode ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-blue-50 text-blue-700 border-blue-200/80'}`}>
                {grandTotal} {isDismantleMode ? 'Dismantle' : 'Aktivasi'}
              </span>
            </div>
            <p className="hidden sm:block text-xs text-slate-500 mt-0.5 truncate">
              {isDismantleMode
                ? 'Matriks sebaran pengambilan ONT (dismantle) harian untuk seluruh stasiun'
                : 'Matriks sebaran aktivasi harian untuk seluruh stasiun'}
            </p>
          </div>
        </div>

        {/* KONTROL TAB, BULAN, TAHUN & EKSPOR (SEBARIS RAPI) */}
        <div className="flex items-center flex-wrap sm:flex-nowrap gap-2 shrink-0">
          {/* TAB SWITCHER: AKTIVASI vs DISMANTLE */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 shrink-0">
            <button
              type="button"
              onClick={() => { setCalendarMode('aktivasi'); setSelectedCell(null); }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${!isDismantleMode
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200/60'
                  : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <Icon name="check-circle" size={13} className={!isDismantleMode ? 'text-blue-600' : 'text-slate-400'} />
              <span>Aktivasi</span>
            </button>
            <button
              type="button"
              onClick={() => { setCalendarMode('dismantle'); setSelectedCell(null); }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${isDismantleMode
                  ? 'bg-white text-slate-800 shadow-xs border border-slate-200/60'
                  : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <Icon name="x-circle" size={13} className={isDismantleMode ? 'text-slate-700' : 'text-slate-400'} />
              <span>Dismantle</span>
            </button>
          </div>

          {/* Navigator Bulan */}
          <div className="inline-flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-1 shadow-inner">
            <button
              onClick={handlePrevMonth}
              title="Bulan Sebelumnya"
              className="p-1.5 hover:bg-white text-slate-600 hover:text-slate-900 rounded-lg transition-colors"
            >
              <Icon name="chevron-left" size={16} />
            </button>

            {/* Dropdown Bulan */}
            <select
              value={currentMonth}
              onChange={(e) => setCurrentMonth(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-slate-800 px-2 py-1 outline-none cursor-pointer hover:text-blue-600"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={idx} value={idx}>{m}</option>
              ))}
            </select>

            {/* Dropdown Tahun */}
            <select
              value={currentYear}
              onChange={(e) => setCurrentYear(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-slate-800 pr-1 py-1 outline-none cursor-pointer hover:text-blue-600"
            >
              {[2024, 2025, 2026, 2027, 2028].map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>

            <button
              onClick={handleNextMonth}
              title="Bulan Berikutnya"
              className="p-1.5 hover:bg-white text-slate-600 hover:text-slate-900 rounded-lg transition-colors"
            >
              <Icon name="chevron-right" size={16} />
            </button>
          </div>

          {/* Tombol Hari Ini / Bulan Ini */}
          <button
            onClick={handleTodayMonth}
            title="Kembali ke Bulan Berjalan"
            className="px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl transition-all shadow-xs"
          >
            Bulan Ini
          </button>


          {/* Tombol Export Excel */}
          <button
            onClick={handleExportExcel}
            title="Unduh tabel ke format Excel (.xlsx)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 rounded-xl transition-all shadow-xs"
          >
            <Icon name="file-spreadsheet" size={14} />
            <span className="hidden sm:inline">Export Excel</span>
          </button>
        </div>
      </div>

      {/* SUB-HEADER / LEGEND (DESKTOP) */}
      <div className="hidden sm:flex px-4 py-2 bg-slate-50/60 border-b border-slate-100 items-center justify-between flex-wrap gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-1.5">
          <Icon name="info" size={13} className="text-slate-400" />
          <span>Geser tabel ke kanan untuk melihat tanggal hingga akhir bulan.</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <span className={`w-3 h-3 rounded inline-block ${isDismantleMode ? 'bg-slate-100 border border-slate-300' : 'bg-blue-50 border border-blue-200'}`}></span>
            <span className="text-[10px]">1-2</span>
          </div>
          <div className="flex items-center gap-1">
            <span className={`w-3 h-3 rounded inline-block ${isDismantleMode ? 'bg-slate-300 border border-slate-400' : 'bg-emerald-50 border border-emerald-200'}`}></span>
            <span className="text-[10px]">3-5</span>
          </div>
          <div className="flex items-center gap-1">
            <span className={`w-3 h-3 rounded inline-block ${isDismantleMode ? 'bg-slate-700' : 'bg-emerald-600'}`}></span>
            <span className="text-[10px]">&gt;5</span>
          </div>
          <span className="text-[10px] text-slate-400 italic">| Klik angka untuk rincian</span>
        </div>
      </div>

      {/* KONTEN MOBILE (< sm): KALENDER 7 KOLOM + RINCIAN PER TANGGAL / RINGKASAN BULANAN */}
      <div className="sm:hidden p-3 space-y-3 bg-white">
        {/* Toggle Mode Mobile */}
        <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setMobileViewMode('calendar')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${mobileViewMode === 'calendar' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
          >
            Kalender Harian
          </button>
          <button
            type="button"
            onClick={() => setMobileViewMode('summary')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${mobileViewMode === 'summary' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
          >
            Total Bulan ({STATIONS_ORDER.length} Stasiun)
          </button>
        </div>

        {mobileViewMode === 'calendar' ? (
          <>
            {/* Grid Kalender 7 Kolom (Senin - Minggu) */}
            <div className="border border-slate-200/80 rounded-xl p-2 bg-slate-50/40">
              <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((dn, i) => (
                  <div key={dn} className={`text-[10px] font-bold uppercase tracking-wider py-1 ${i === 6 ? 'text-rose-500' : i === 5 ? 'text-amber-600' : 'text-slate-500'}`}>
                    {dn}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: (new Date(currentYear, currentMonth, 1).getDay() + 6) % 7 }).map((_, padIdx) => (
                  <div key={`pad-${padIdx}`} className="h-12" />
                ))}
                {daysList.map((d) => {
                  const count = dailyTotals[d.dateStr] || 0;
                  const isSelected = mobileSelectedDate === d.dateStr;
                  const badgeClass = count === 0
                    ? 'text-slate-300'
                    : isDismantleMode
                      ? (count <= 5
                        ? 'bg-slate-100 text-slate-700 border border-slate-200'
                        : count <= 15
                          ? 'bg-slate-300/80 text-slate-800 border border-slate-400/70'
                          : 'bg-slate-700 text-white')
                      : (count <= 10
                        ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                        : count <= 25
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          : 'bg-emerald-600 text-white');

                  return (
                    <button
                      key={d.day}
                      type="button"
                      onClick={() => setMobileSelectedDate(d.dateStr)}
                      className={`h-12 rounded-lg flex flex-col items-center justify-between py-1 px-0.5 transition-all cursor-pointer border ${isSelected
                          ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/20 shadow-2xs'
                          : d.isToday
                            ? 'bg-white border-blue-300'
                            : 'bg-white border-slate-100 hover:border-slate-300'
                        }`}
                    >
                      <span className={`text-[10px] font-bold leading-none ${isSelected ? 'text-blue-700' : d.isSunday ? 'text-rose-600' : 'text-slate-700'}`}>
                        {d.day}
                      </span>
                      <span className={`text-[9px] font-extrabold leading-none px-1.5 py-0.5 rounded-md min-w-[22px] text-center ${badgeClass}`}>
                        {count > 0 ? count : '-'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rincian Stasiun pada Tanggal Terpilih */}
            {(() => {
              const selectedDayObj = daysList.find(d => d.dateStr === mobileSelectedDate);
              const dayTotal = dailyTotals[mobileSelectedDate] || 0;
              const activeStations = STATIONS_ORDER
                .map(st => ({
                  station: st,
                  items: (matrixData[st] && matrixData[st][mobileSelectedDate]) || []
                }))
                .filter(x => x.items.length > 0)
                .sort((a, b) => b.items.length - a.items.length);

              return (
                <div className="border border-slate-200/80 rounded-xl overflow-hidden bg-white">
                  <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      {selectedDayObj ? `${selectedDayObj.dayName}, ${selectedDayObj.day} ${MONTH_NAMES[currentMonth]} ${currentYear}` : mobileSelectedDate}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isDismantleMode ? 'bg-slate-200 text-slate-700' : 'bg-blue-100 text-blue-700'}`}>
                      {dayTotal} {isDismantleMode ? 'Dismantle' : 'Aktivasi'}
                    </span>
                  </div>

                  {activeStations.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      {isDismantleMode ? 'Belum ada dismantle ONT pada tanggal ini.' : 'Belum ada aktivasi pada tanggal ini.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeStations.map(({ station, items }) => (
                        <button
                          key={station}
                          type="button"
                          onClick={() => {
                            if (selectedDayObj) {
                              setSelectedCell({
                                station,
                                dateStr: selectedDayObj.dateStr,
                                dayName: selectedDayObj.dayName,
                                dayNumber: selectedDayObj.day,
                                items
                              });
                              setSearchQuery('');
                            }
                          }}
                          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-slate-800 truncate">{station}</div>
                            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-1">
                              <div
                                className="h-full bg-emerald-500 rounded-full"
                                style={{ width: `${Math.min((items.length / Math.max(dayTotal, 1)) * 100, 100)}%` }}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-md text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {items.length}
                            </span>
                            <Icon name="chevron-right" size={14} className="text-slate-400" />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        ) : (
          /* Ringkasan Total Bulanan per Stasiun di Mobile */
          <div className="border border-slate-200/80 rounded-xl overflow-hidden divide-y divide-slate-100 bg-white">
            {(() => {
              const sortedStations = [...STATIONS_ORDER]
                .map(st => ({ st, total: stationTotals[st] || 0 }))
                .sort((a, b) => b.total - a.total);
              const maxTotal = Math.max(...sortedStations.map(s => s.total), 1);

              return sortedStations.map(({ st, total }, idx) => (
                <div key={st} className="px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-800 truncate">{st}</div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full bg-blue-500 rounded-full"
                          style={{ width: `${Math.min((total / maxTotal) * 100, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md text-xs font-black bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                    {total}
                  </span>
                </div>
              ));
            })()}
          </div>
        )}
      </div>

      {/* KONTEN UTAMA DESKTOP (>= sm): TABEL MATRIKS */}
      <div className="hidden sm:block overflow-x-auto max-h-[560px] overflow-y-auto relative">
        {/* VISUALISASI GRAFIK BATANG SAMAR DI BACKGROUND TABEL */}
        <svg
          className="absolute top-0 left-0 pointer-events-none select-none z-0"
          style={{
            width: `${bgChartData.totalTableWidth}px`,
            height: `${bgChartData.yBaseline + 42}px`
          }}
          aria-hidden="true"
        >
          <defs>
            {/* Gradient untuk Bar Harian Standar */}
            <linearGradient id="bgBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isDismantleMode ? '#64748b' : '#3b82f6'} stopOpacity="0.16" />
              <stop offset="70%" stopColor={isDismantleMode ? '#94a3b8' : '#60a5fa'} stopOpacity="0.08" />
              <stop offset="100%" stopColor={isDismantleMode ? '#cbd5e1' : '#93c5fd'} stopOpacity="0.02" />
            </linearGradient>

            {/* Gradient untuk Bar Hari Ini */}
            <linearGradient id="bgBarTodayGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isDismantleMode ? '#475569' : '#2563eb'} stopOpacity="0.25" />
              <stop offset="70%" stopColor={isDismantleMode ? '#64748b' : '#3b82f6'} stopOpacity="0.14" />
              <stop offset="100%" stopColor={isDismantleMode ? '#94a3b8' : '#60a5fa'} stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {/* Batang Kolom Samar Tiap Hari */}
          {bgChartData.bars.map((bar) => {
            if (bar.barHeight <= 0) return null;
            return (
              <rect
                key={bar.day}
                x={bar.barX}
                y={bar.barY}
                width={bar.barWidth}
                height={bar.barHeight}
                rx={4}
                fill={bar.isToday ? 'url(#bgBarTodayGrad)' : 'url(#bgBarGrad)'}
              />
            );
          })}
        </svg>

        <table
          className="w-full text-left border-collapse text-xs whitespace-nowrap relative z-10"
          style={{ width: `${bgChartData.totalTableWidth}px`, minWidth: `${bgChartData.totalTableWidth}px` }}
        >
          {/* KOLOM LEBAR PASTI */}
          <colgroup>
            <col className="w-[112px] min-w-[112px] sm:w-[170px] sm:min-w-[170px]" />
            {daysList.map(d => (
              <col key={d.day} style={{ width: '42px', minWidth: '42px' }} />
            ))}
            <col className="w-[52px] min-w-[52px] sm:w-[70px] sm:min-w-[70px]" />
          </colgroup>

          {/* HEADER ROW */}
          <thead>
            <tr className="h-[44px]">
              {/* Kolom Stasiun (FROZEN / STICKY LEFT) */}
              <th className="sticky left-0 top-0 z-30 bg-slate-100 text-slate-700 font-bold px-2.5 sm:px-4 py-3 w-[112px] min-w-[112px] max-w-[112px] sm:w-[170px] sm:min-w-[170px] sm:max-w-[170px] border-b border-r border-slate-200 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.08)]">
                <div className="flex items-center justify-between">
                  <span>STASIUN</span>
                  <span className="hidden sm:inline text-[9px] font-normal text-slate-400 uppercase tracking-widest">(11 ST)</span>
                </div>
              </th>

              {/* Kolom Tanggal 1 s/d Akhir Bulan */}
              {daysList.map(d => {
                const isSun = d.isSunday;
                const isSat = d.isSaturday;
                return (
                  <th
                    key={d.day}
                    className={`sticky top-0 z-20 px-1 py-2 min-w-[42px] max-w-[42px] text-center border-b border-r border-slate-200 transition-colors select-none ${d.isToday
                      ? 'bg-blue-600 text-white font-black'
                      : isSun
                        ? 'bg-rose-50/80 text-rose-600 font-bold'
                        : isSat
                          ? 'bg-amber-50/70 text-amber-700 font-semibold'
                          : 'bg-slate-50 text-slate-600 font-semibold'
                      }`}
                    title={`${d.dayName}, ${d.day} ${MONTH_NAMES[currentMonth]} ${currentYear}${d.isToday ? ' (Hari Ini)' : ''}`}
                  >
                    <div className="text-[11px] leading-tight font-bold">{d.day}</div>
                    <div className={`text-[8px] uppercase tracking-wider ${d.isToday ? 'text-blue-100' : 'text-slate-400'}`}>
                      {d.dayName}
                    </div>
                  </th>
                );
              })}

              {/* Kolom Total Stasiun (STICKY RIGHT - SOLID OPAQUE) */}
              <th
                className={`sticky right-0 top-0 z-30 font-extrabold px-2 sm:px-3 py-3 min-w-[54px] sm:min-w-[70px] text-center border-l-2 ${isDismantleMode
                    ? 'bg-slate-100 text-slate-800 border-slate-300'
                    : 'bg-[#eff6ff] text-blue-900 border-blue-200'
                  }`}
                style={{
                  boxShadow: 'inset 0 -1px 0 #cbd5e1, -4px 0 6px -2px rgba(0,0,0,0.1)'
                }}
              >
                TOTAL
              </th>
            </tr>
          </thead>

          {/* BODY ROWS (STASIUN WADU S/D KRENGSENG) */}
          <tbody className="divide-y divide-slate-100">
            {STATIONS_ORDER.map((st, sIdx) => {
              const rowTotal = stationTotals[st] || 0;
              return (
                <tr key={st} className="group hover:bg-slate-50/80 transition-colors h-[36px]">
                  {/* KOLOM STASIUN (FROZEN / STICKY LEFT) */}
                  <td className="sticky left-0 z-20 bg-white group-hover:bg-slate-50 text-slate-800 font-semibold px-2.5 sm:px-4 py-2 w-[112px] min-w-[112px] max-w-[112px] sm:w-[170px] sm:min-w-[170px] sm:max-w-[170px] border-b border-r border-slate-200 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.08)]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 truncate">
                        <span className="hidden sm:flex w-5 h-5 rounded-full bg-slate-100 text-slate-500 font-bold text-[10px] items-center justify-center shrink-0">
                          {sIdx + 1}
                        </span>
                        <span className="truncate text-[11px] sm:text-xs font-bold text-slate-700" title={st}>
                          {st}
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* KOLOM TANGGAL 1 s/d Akhir Bulan */}
                  {daysList.map(d => {
                    const customers = matrixData[st]?.[d.dateStr] || [];
                    const count = customers.length;
                    return (
                      <td
                        key={d.day}
                        className={`text-center p-0.5 border-b border-r border-slate-100/90 transition-colors ${d.isToday ? 'bg-blue-50/15' : d.isWeekend ? 'bg-slate-50/30' : ''
                          }`}
                      >
                        {count > 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCell({
                              station: st,
                              date: d.dateStr,
                              dayName: d.dayName,
                              dayNumber: d.day,
                              items: customers
                            })}
                            className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] transition-all cursor-pointer ${getBadgeStyle(count)}`}
                            title={`${st} - ${d.day} ${MONTH_NAMES[currentMonth]}: ${count} aktivasi (Klik untuk rincian)`}
                          >
                            {count}
                          </button>
                        ) : (
                          <span className="text-slate-300 font-mono text-[10px] select-none">-</span>
                        )}
                      </td>
                    );
                  })}

                  {/* TOTAL BARIS STASIUN (STICKY RIGHT - SOLID OPAQUE DENGAN GARIS PERBARIS) */}
                  <td
                    className={`sticky right-0 z-20 font-bold text-center px-3 py-2 border-l-2 transition-colors ${isDismantleMode
                        ? 'bg-slate-50 group-hover:bg-slate-100 text-slate-800 border-slate-200'
                        : 'bg-[#eff6ff] group-hover:bg-[#dbeafe] text-blue-800 border-blue-200'
                      }`}
                    style={{
                      boxShadow: 'inset 0 -1px 0 #cbd5e1, -4px 0 6px -2px rgba(0,0,0,0.08)'
                    }}
                  >
                    <span className={rowTotal > 0 ? (isDismantleMode ? 'text-slate-800 font-black' : 'text-blue-700 font-black') : 'text-slate-400'}>
                      {rowTotal}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>

          {/* FOOTER ROW: TOTAL HARIAN (STICKY BOTTOM) */}
          <tfoot>
            <tr className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-slate-300 font-bold h-[42px]">
              {/* CELL TOTAL HARIAN (STICKY LEFT & BOTTOM) */}
              <td className="sticky left-0 bottom-0 z-40 bg-slate-200 text-slate-800 px-2.5 sm:px-4 py-2 border-r border-slate-300 font-black text-[11px] sm:text-xs shadow-[3px_0_6px_-2px_rgba(0,0,0,0.12)]">
                TOTAL HARIAN
              </td>

              {/* KOLOM TANGGAL TOTAL */}
              {daysList.map(d => {
                const dayCount = dailyTotals[d.dateStr] || 0;

                return (
                  <td
                    key={d.day}
                    className={`text-center py-2.5 px-0.5 border-r border-slate-200 text-[11px] font-black ${d.isToday ? 'bg-blue-100/90 text-blue-900' : 'bg-slate-100 text-slate-700'
                      }`}
                    title={`Total Seluruh Stasiun (${d.day} ${MONTH_NAMES[currentMonth]}): ${dayCount}`}
                  >
                    <span className="leading-tight">{dayCount > 0 ? dayCount : '-'}</span>
                  </td>
                );
              })}

              {/* GRAND TOTAL CELL (STICKY RIGHT & BOTTOM) */}
              <td className={`sticky right-0 bottom-0 z-40 text-white text-center py-2.5 px-3 font-black text-xs sm:text-sm border-l shadow-[-3px_0_6px_-2px_rgba(0,0,0,0.18)] ${isDismantleMode ? 'bg-slate-700 border-slate-800' : 'bg-blue-600 border-blue-700'}`}>
                {grandTotal}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* FOOTER STATS INFO */}
      <div className="p-3 sm:px-5 bg-white border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1.5 sm:gap-2 text-xs text-slate-500">
        <div className="flex items-center justify-between sm:justify-start w-full sm:w-auto gap-3 sm:gap-4 flex-wrap">
          <span>
            Total Bulan Ini: <strong className="text-slate-800">{grandTotal} Pelanggan</strong>
          </span>
          <span className="hidden sm:inline text-slate-300">•</span>
          <span>
            Rata-rata: <strong className="text-slate-800">{(grandTotal / daysInMonth).toFixed(1)} / hari</strong>
          </span>
        </div>
        <div className="text-[10px] sm:text-[11px] text-slate-400">
          {isDismantleMode
            ? '*Data bersumber dari pelanggan berstatus DISMANTLED pada tanggal dismantle terkait.'
            : '*Data bersumber dari seluruh historis aktivasi (Aktif, Suspend, Ready to Dismantle, Dismantled) pada tanggal aktivasi terkait.'}
        </div>
      </div>

      {/* MODAL POPUP RINCIAN AKTIVASI HARIAN PER STASIUN */}
      <MobileBottomSheet
        isOpen={Boolean(selectedCell)}
        onClose={() => { setSelectedCell(null); setSearchQuery(''); }}
        maxWidthClass="max-w-6xl lg:max-w-[85vw]"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border-slate-200"
      >
        {selectedCell && (
          <>
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/90">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold shadow-xs shrink-0 ${isDismantleMode ? 'bg-slate-200/80 border-slate-300 text-slate-700' : 'bg-emerald-100/90 border-emerald-200 text-emerald-700'}`}>
                  <Icon name={isDismantleMode ? 'x-circle' : 'check-circle'} size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-base text-slate-800">
                      {isDismantleMode ? 'Rincian Dismantle ONT' : 'Rincian Aktivasi'}: {selectedCell.station}
                    </h3>
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${isDismantleMode ? 'bg-slate-100 text-slate-700 border-slate-300' : 'bg-blue-100 text-blue-800 border border-blue-200'}`}>
                      {selectedCell.dayName}, {selectedCell.dayNumber} {MONTH_NAMES[currentMonth]} {currentYear}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 flex-wrap">
                    <span>
                      Total {isDismantleMode ? 'Dismantle' : 'Selesai'}: <strong className={`font-bold ${isDismantleMode ? 'text-slate-800' : 'text-emerald-700'}`}>{selectedCell.items.length} Pelanggan</strong>
                    </span>
                    {!isDismantleMode && totalCableMeters > 0 && (
                      <>
                        <span className="text-slate-300">•</span>
                        <span>
                          Total Precon: <strong className="text-blue-700 font-bold">{totalCableMeters} meter</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportModalExcel}
                  title="Unduh rincian hari ini ke format Excel"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 rounded-xl transition-all shadow-xs cursor-pointer"
                >
                  <Icon name="file-spreadsheet" size={14} />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedCell(null); setSearchQuery(''); }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 transition-colors cursor-pointer"
                  title="Tutup (Esc)"
                >
                  <Icon name="x" size={20} />
                </button>
              </div>
            </div>

            {/* Modal Search Bar & Toolbar */}
            <div className="px-5 py-3 border-b border-slate-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="relative w-full sm:w-80">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari ID, nama, ODP, alamat, atau petugas..."
                  className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:border-blue-500 focus:bg-white transition-all font-medium"
                />
                <div className="absolute left-3 top-2.5 text-slate-400 pointer-events-none">
                  <Icon name="search" size={14} />
                </div>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-500 self-end sm:self-auto font-medium">
                Menampilkan <strong className="text-slate-800 font-bold">{filteredModalItems.length}</strong> dari {selectedCell.items.length} pelanggan
              </div>
            </div>

            {/* Modal Body: Tabel Data Pelanggan Resmi */}
            <div className="overflow-x-auto overflow-y-auto max-h-[54vh] flex-1">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap min-w-[720px]">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 sticky top-0 z-10 text-[11px]">
                  <tr>
                    <th className="px-4 py-3 text-center w-12">NO</th>
                    <th className="px-4 py-3">ID PELANGGAN</th>
                    <th className="px-4 py-3">NAMA PELANGGAN</th>
                    <th className="px-4 py-3">ALAMAT / ODP</th>
                    <th className="px-4 py-3 text-center">{isDismantleMode ? 'ALASAN / CATATAN' : 'KABEL'}</th>
                    <th className="px-4 py-3">{isDismantleMode ? 'PETUGAS DISMANTLE' : 'PETUGAS AKTIVASI'}</th>
                    <th className="px-4 py-3 text-center">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredModalItems.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="px-6 py-12 text-center text-slate-400">
                        <p className="font-medium">Tidak ada data pelanggan yang cocok dengan kata kunci pencarian.</p>
                      </td>
                    </tr>
                  ) : (
                    filteredModalItems.map((cust, idx) => {
                      const disPetugas = isDismantleMode ? getDismantlePetugas(cust) : '';
                      return (
                        <tr key={cust.idPelanggan || idx} className="hover:bg-blue-50/40 transition-colors">
                          <td className="px-4 py-3 text-center text-slate-400 font-bold">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                              {cust.idPelanggan || '-'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-800">
                            {cust.namaPelanggan || 'Tanpa Nama'}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {cust.odpAktual && (
                              <div className="font-semibold text-blue-600">
                                {cust.odpAktual}{cust.portOdp ? ` (P.${cust.portOdp})` : ''}
                              </div>
                            )}
                            {cust.alamat ? (
                              <span className="text-[11px] text-slate-400 block truncate max-w-[280px]" title={cust.alamat}>
                                {cust.alamat}
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {isDismantleMode ? (
                              <span className="text-xs text-slate-600 block truncate max-w-[220px] mx-auto" title={cust.reasonDismantle || cust.reason_dismantle || ''}>
                                {cust.reasonDismantle || cust.reason_dismantle || '-'}
                              </span>
                            ) : cust.kabelPrecon ? (
                              <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded text-xs font-bold border border-slate-200">
                                {cust.kabelPrecon}
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {isDismantleMode ? (
                              disPetugas ? (
                                <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-xs">
                                  <Icon name="user" size={12} className="text-slate-400 shrink-0" />
                                  <span>{disPetugas}</span>
                                </div>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )
                            ) : cust.petugasAktivasi ? (
                              <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 border border-blue-100 inline-flex items-center gap-1">
                                @{String(cust.petugasAktivasi).replace(/^@/, '')}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Petugas -</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {isDismantleMode ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300">
                                DISMANTLED
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 border border-emerald-200">
                                AKTIF
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-500 text-xs">
                <span>Stasiun: <strong className="text-slate-700 font-bold">{selectedCell.station}</strong></span>
                <span className="text-slate-300">•</span>
                <span>Total: <strong className="text-blue-600 font-bold">{selectedCell.items.length} Pelanggan</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportModalExcel}
                  className="sm:hidden px-3 py-1.5 rounded-xl font-bold bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs cursor-pointer"
                >
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedCell(null); setSearchQuery(''); }}
                  className="px-4 py-2 rounded-xl font-bold bg-slate-200 hover:bg-slate-300 text-slate-700 transition-colors shadow-xs cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </>
        )}
      </MobileBottomSheet>
    </div>
  );
}
