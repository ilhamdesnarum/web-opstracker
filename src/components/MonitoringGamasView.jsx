import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../supabaseClient';
import Icon from './Icon';

function MonitoringGamasView() {
  const STATION_CHAIN = [
    { name: "Wadu", abbr: "WDU" },
    { name: "Randublatung", abbr: "RBG" },
    { name: "Sulur", abbr: "SL" },
    { name: "Kradenan", abbr: "KNN" },
    { name: "Brumbung", abbr: "BBG" },
    { name: "Alastua", abbr: "ATA" },
    { name: "Semarang Tawang", abbr: "SMT" },
    { name: "Kaliwungu", abbr: "KLN" },
    { name: "Kalibodri", abbr: "KBD" },
    { name: "Weleri", abbr: "WLR" },
    { name: "Krengseng", abbr: "KNS" },
  ];

  const [gamasData, setGamasData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const calculateTTR = (downtime, uptime) => {
    if (!downtime) return '-';
    // Assume downtime and uptime are in format "YYYY-MM-DD HH:mm:ss" or similar parseable string.
    const start = new Date(downtime.replace(' ', 'T'));
    const end = uptime ? new Date(uptime.replace(' ', 'T')) : new Date();

    if (isNaN(start.getTime())) return '-';

    const diffMs = end - start;
    if (diffMs < 0) return '-';

    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    if (diffHours === 0 && diffMinutes === 0) return '< 1m';
    if (diffHours === 0) return `${diffMinutes}m`;
    return `${diffHours}h ${diffMinutes}m`;
  };
  const [filterStation, setFilterStation] = useState(null);
  const [searchLog, setSearchLog] = useState('');
  const [selectedGamas, setSelectedGamas] = useState(null); // State baru untuk melihat data spesifik
  const [filterMonth, setFilterMonth] = useState(''); // YYYY-MM
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'calendar'
  // State untuk form input gamas
  const [showInputModal, setShowInputModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    id: null,
    stasiun: [],
    penyebab: '',
    downtime: '',
    uptime: '',
  });

  const openModal = (gamas = null) => {
    if (gamas) {
      setFormData({
        id: gamas.id,
        stasiun: (gamas.stasiun || '').split(',').map(s => s.trim()).filter(Boolean),
        penyebab: gamas.penyebab || gamas.rca || '',
        downtime: gamas.downtime ? gamas.downtime.replace(' ', 'T').slice(0, 16) : '',
        uptime: gamas.uptime ? gamas.uptime.replace(' ', 'T').slice(0, 16) : '',
      });
    } else {
      setFormData({ id: null, stasiun: [], penyebab: '', downtime: '', uptime: '' });
    }
    setShowInputModal(true);
  };

  const handleStationToggle = (st) => {
    setFormData(prev => ({
      ...prev,
      stasiun: prev.stasiun.includes(st)
        ? prev.stasiun.filter(s => s !== st)
        : [...prev.stasiun, st]
    }));
  };

  const handleSaveGamas = async () => {
    if (formData.stasiun.length === 0 || !formData.downtime) {
      alert("Pilih minimal 1 stasiun dan isi waktu downtime!");
      return;
    }
    setIsSubmitting(true);

    // Pastikan downtime detik ada
    const dtFormat = formData.downtime.length <= 16 ? formData.downtime + ':00' : formData.downtime;
    const utFormat = formData.uptime ? (formData.uptime.length <= 16 ? formData.uptime + ':00' : formData.uptime) : null;

    const payload = {
      stasiun: formData.stasiun.join(', '),
      penyebab: formData.penyebab,
      downtime: dtFormat.replace('T', ' '),
      uptime: utFormat ? utFormat.replace('T', ' ') : null,
      status: utFormat ? 'RESOLVED' : 'OPEN',
    };

    try {
      if (formData.id) {
        const { error } = await supabase.from('rekap_massal').update(payload).eq('id', formData.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('rekap_massal').insert([payload]);
        if (error) throw error;
      }

      setShowInputModal(false);
      setFormData({ id: null, stasiun: [], penyebab: '', downtime: '', uptime: '' });
      loadData(true);
    } catch (err) {
      console.error(err);
      alert("Gagal menyimpan data: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteGamas = async (id) => {
    if (!window.confirm("Apakah Anda yakin ingin menghapus data gangguan massal ini?")) return;
    try {
      const { error } = await supabase.from('rekap_massal').delete().eq('id', id);
      if (error) throw error;
      loadData(true);
    } catch (err) {
      console.error(err);
      alert("Gagal menghapus data: " + err.message);
    }
  };
  const loadData = async (showSpin = false) => {
    if (showSpin) setIsRefreshing(true);
    try {
      const { data, error } = await supabase
        .from('rekap_massal')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      } else {
        setGamasData(data || []);
        setLoadError(null);
      }
    } catch (e) {
      setLoadError(e.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    const ch = supabase
      .channel('gamas_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rekap_massal' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          setGamasData(prev => [payload.new, ...prev]);
        } else if (payload.eventType === 'UPDATE') {
          setGamasData(prev => prev.map(item => item.id === payload.new.id ? { ...item, ...payload.new } : item));
        } else if (payload.eventType === 'DELETE') {
          setGamasData(prev => prev.filter(item => item.id !== payload.old.id));
        }
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  const isDone = (g) => g.uptime != null || ['DONE', 'SELESAI', 'RESOLVED', 'CLOSED'].includes(String(g.status || '').toUpperCase());

  // Fungsi untuk mengekstrak array nama stasiun dari string koma
  const parseStations = (stasiunStr) => {
    if (!stasiunStr) return [];
    return stasiunStr.split(',').map(s => {
      let st = s.trim().toLowerCase();
      if (st === 'tawang') return 'semarang tawang';
      return st;
    });
  };

  // Jika ada log yang di-klik, ambil stasiun dari log tersebut.
  // Jika tidak, ambil dari semua gangguan aktif.
  const activeStations = useMemo(() => {
    if (selectedGamas) {
      return new Set(parseStations(selectedGamas.stasiun));
    }
    const activeSets = gamasData.filter(g => !isDone(g)).map(g => parseStations(g.stasiun)).flat();
    return new Set(activeSets);
  }, [gamasData, selectedGamas]);

  const countActive = (name) => {
    if (selectedGamas) return parseStations(selectedGamas.stasiun).includes(name.toLowerCase()) ? 1 : 0;
    return gamasData.filter(g => !isDone(g) && parseStations(g.stasiun).includes(name.toLowerCase())).length;
  };

  const displayData = useMemo(() => {
    let d = gamasData;
    if (filterStation) d = d.filter(g => String(g.stasiun || '').toLowerCase().includes(filterStation.toLowerCase()));

    if (filterMonth) {
      d = d.filter(g => {
        const dateStr = g.downtime || g.created_at;
        return dateStr && dateStr.startsWith(filterMonth);
      });
    }
    if (searchLog.trim()) {
      const q = searchLog.toLowerCase();
      d = d.filter(g =>
        String(g.stasiun || '').toLowerCase().includes(q) ||
        String(g.penyebab || '').toLowerCase().includes(q) ||
        String(g.kronologi || '').toLowerCase().includes(q) ||
        String(g.area_terdampak || '').toLowerCase().includes(q)
      );
    }
    return d;
  }, [gamasData, filterStation, filterMonth, searchLog]);

  const totalAktif = gamasData.filter(g => !isDone(g)).length;

  const fmtDate = (ts) => {
    if (!ts) return '-';
    try {
      const d = new Date(ts);
      const p = n => String(n).padStart(2, '0');
      return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    } catch { return String(ts); }
  };

  const renderCalendarView = () => {
    let year, month;
    if (filterMonth) {
      [year, month] = filterMonth.split('-').map(Number);
      month -= 1; // 0-indexed
    } else {
      const d = new Date();
      year = d.getFullYear();
      month = d.getMonth();
    }

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    const eventsByDay = {};
    displayData.forEach(g => {
      const dStr = g.downtime || g.created_at;
      if (!dStr) return;
      const d = new Date(dStr);
      if (d.getFullYear() === year && d.getMonth() === month) {
        const day = d.getDate();
        if (!eventsByDay[day]) eventsByDay[day] = [];
        eventsByDay[day].push(g);
      }
    });

    const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const blanks = Array.from({ length: startingDayOfWeek }, (_, i) => i);

    return (
      <div className="p-2 px-4 bg-slate-50/50 rounded-b-2xl overflow-hidden relative">
        <div className="grid grid-cols-7 gap-1.5 animate-fade">
          {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d, idx) => (
            <div key={d} className={`text-center text-[11px] font-bold py-1 ${idx === 0 ? 'text-rose-500' : 'text-slate-500'}`}>{d}</div>
          ))}
          {blanks.map(b => (
            <div key={`blank-${b}`} className="p-1 border border-transparent"></div>
          ))}
          {daysArray.map(day => {
            const events = eventsByDay[day] || [];
            const hasEvent = events.length > 0;
            const isSunday = new Date(year, month, day).getDay() === 0;
            return (
              <div
                key={day}
                className={`relative p-1.5 px-2 rounded-xl border ${hasEvent ? 'bg-rose-50 border-rose-200 cursor-pointer hover:shadow-md hover:-translate-y-0.5 transition-all group' : 'bg-white border-slate-100'} min-h-[50px] sm:min-h-[58px] flex flex-col shadow-sm`}
                title={hasEvent ? `Stasiun Terdampak:\n${events.map(e => e.stasiun).join('\n')}` : ''}
              >
                <span className={`text-xs font-bold ${hasEvent ? 'text-rose-600' : isSunday ? 'text-rose-500' : 'text-slate-600'}`}>{day}</span>
                {hasEvent && (
                  <div className="mt-auto space-y-1 w-full">
                    {events.map((ev, idx) => {
                      const stList = (ev.stasiun || '').split(',').map(s => s.trim());
                      const label = stList[0] + (stList.length > 1 ? ` +${stList.length - 1}` : '');
                      return (
                        <div key={idx} className="text-[9px] font-bold bg-rose-500 text-white px-1.5 py-0.5 rounded truncate shadow-sm w-full leading-tight">
                          {label}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto flex flex-col gap-5 pb-8 page-enter">

      {/* â”€â”€ STATS BAR â”€â”€ */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className={`p-3 rounded-2xl shadow-lg text-white ${totalAktif > 0 ? 'bg-rose-600 shadow-rose-500/30' : 'bg-emerald-600 shadow-emerald-500/20'}`}>
            <Icon name="activity" size={24} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-800 leading-none">Monitoring Gangguan Massal</h2>
            <p className={`text-sm mt-1 font-semibold ${totalAktif > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {totalAktif > 0 ? `${totalAktif} Gangguan Massal Aktif` : 'Semua stasiun beroperasi normal'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {filterStation && (
            <button onClick={() => setFilterStation(null)} className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-all">
              <Icon name="x" size={12} /> Reset Filter
            </button>
          )}
          <button onClick={() => loadData(true)} disabled={isRefreshing}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-600 text-xs font-bold rounded-xl shadow-sm hover:bg-slate-50 transition-all disabled:opacity-50">
            <Icon name="refresh-cw" size={13} className={isRefreshing ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* â”€â”€ STATION CHAIN VISUALIZATION â”€â”€ */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-5 gap-3">
          <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2">
            <Icon name="network" size={15} className={selectedGamas ? "text-blue-600" : "text-blue-500"} />
            {selectedGamas ? 'Stasiun Terdampak Gamas' : 'Peta Jaringan Stasiun (Live)'}
            {!selectedGamas && <span className="text-[10px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full ml-1">Klik tabel untuk visualisasi historis</span>}
          </h3>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold">
            {selectedGamas && (
              <button onClick={() => setSelectedGamas(null)} className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 border border-blue-200 rounded-lg transition-all mr-2 shadow-sm">
                <Icon name="arrow-left" size={12} /> Kembali ke Live Monitoring
              </button>
            )}
            <span className="flex items-center gap-1.5 text-emerald-600"><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />Normal</span>
            <span className="flex items-center gap-1.5 text-rose-600"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse inline-block" />Terdampak</span>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center h-40 gap-3 text-slate-400">
            <div className="w-6 h-6 border-2 border-slate-200 border-t-blue-500 rounded-full animate-spin" />
            <span className="text-sm font-medium">Memuat data...</span>
          </div>
        ) : loadError ? (
          <div className="flex items-center justify-center h-40 text-rose-500 text-sm font-medium gap-2">
            <Icon name="alert-circle" size={18} /> Gagal memuat: {loadError}
          </div>
        ) : (
          <div className="overflow-x-auto pb-3 no-scrollbar">
            <div className="flex items-end justify-between min-w-max lg:min-w-0 lg:w-full px-4 py-6 gap-2 lg:gap-0">
              {STATION_CHAIN.map((st, idx) => {
                const affected = activeStations.has(st.name.toLowerCase());
                const selected = filterStation === st.name;
                const cnt = countActive(st.name);
                const nextAff = idx < STATION_CHAIN.length - 1 && activeStations.has(STATION_CHAIN[idx + 1].name.toLowerCase());
                const lineRed = affected || nextAff;

                return (
                  <React.Fragment key={st.name}>
                    {/* NODE */}
                    <div className="flex flex-col items-center">
                      <div className="relative">
                        {affected && (
                          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-400 opacity-25 pointer-events-none" style={{ width: '96px', height: '96px', animation: 'ping 1.5s cubic-bezier(0,0,0.2,1) infinite' }} />
                        )}
                        <button
                          onClick={() => setFilterStation(selected ? null : st.name)}
                          title={`${st.name}${affected ? ' : OLT Down' : ' : Online'}`}
                          className={`
                            relative z-10 flex flex-col items-center w-[76px] rounded-2xl border-2 px-1 py-2.5 cursor-pointer transition-all duration-200 shadow-sm
                            ${selected ? 'bg-blue-600 border-blue-500 shadow-blue-400/40 shadow-lg scale-110'
                              : affected ? 'bg-rose-600 border-rose-400 shadow-rose-500/40 shadow-lg scale-105'
                                : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-md hover:-translate-y-1'}
                          `}
                        >
                          {/* Affected badge */}
                          {affected && !selectedGamas && (
                            <div className="absolute -top-2 -right-2 w-5 h-5 bg-rose-200 text-rose-800 text-[10px] font-black rounded-full flex items-center justify-center border-2 border-white shadow">
                              !
                            </div>
                          )}
                          {/* Icon */}
                          <div className={`w-7 h-7 rounded-xl flex items-center justify-center mb-1.5 ${selected || affected ? 'bg-white/20' : 'bg-slate-50 border border-slate-200'}`}>
                            <Icon name={affected ? 'wifi-off' : 'radio'} size={14} className={selected || affected ? 'text-white' : 'text-blue-500'} />
                          </div>
                          <span className={`text-[9px] font-black tracking-widest uppercase ${selected || affected ? 'text-white/70' : 'text-slate-400'}`}>{st.abbr}</span>
                          <span className={`text-[10px] font-bold text-center leading-tight mt-0.5 px-0.5 ${selected || affected ? 'text-white' : 'text-slate-700'}`}>{st.name}</span>
                          {/* Status dot */}
                          <div className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 border-white shadow ${selected ? 'bg-blue-400' : affected ? 'bg-rose-300 animate-pulse' : 'bg-emerald-500'}`} />
                        </button>
                      </div>
                      <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-4">RBS</span>
                    </div>

                    {/* CONNECTOR */}
                    {idx < STATION_CHAIN.length - 1 && (
                      <div className="flex items-center self-center mb-5 mx-0 lg:mx-[-2px] flex-1 min-w-[15px] lg:min-w-[2px] z-0" style={{ marginTop: '-14px' }}>
                        <div className={`w-full h-1.5 rounded-none overflow-hidden relative ${lineRed ? 'bg-rose-200' : 'bg-blue-400'}`}>
                          {lineRed ? (
                            <div className="absolute inset-y-0 rounded-none bg-rose-500 w-full animate-pulse" />
                          ) : (
                            <div className="absolute inset-y-0 rounded-none bg-blue-300" style={{ width: '45%', animation: 'slideConnector 2s linear infinite' }} />
                          )}
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* â”€â”€ LOG TABLE â”€â”€ */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 flex flex-col overflow-hidden">
        {/* Table header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/60">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewMode(v => v === 'list' ? 'calendar' : 'list')}
              className="p-1.5 rounded-lg hover:bg-slate-200 transition-colors bg-slate-100 border border-slate-200 shadow-sm group"
              title="Ganti Tampilan (List / Kalender)"
            >
              <Icon name={viewMode === 'list' ? "calendar" : "list"} size={15} className="text-slate-600 group-hover:text-blue-600 transition-colors" />
            </button>
            <h3 className="text-sm font-bold text-slate-700 ml-1">Log Gangguan Massal</h3>
            {filterStation && (
              <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                Filter: {filterStation}
              </span>
            )}
            <span className="text-xs font-bold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">{displayData.length} data</span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative">
              <Icon name="calendar" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="month"
                value={filterMonth}
                onChange={e => setFilterMonth(e.target.value)}
                className="w-full sm:w-[140px] pl-8 pr-2 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-300 transition-all cursor-pointer shadow-sm [color-scheme:light]"
              />
            </div>
            <div className="relative w-full sm:w-64">
              <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text" value={searchLog} onChange={e => setSearchLog(e.target.value)}
                placeholder="Cari stasiun, penyebab..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-300 transition-all"
              />
            </div>
            <button
              onClick={() => openModal()}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-sm whitespace-nowrap"
            >
              <Icon name="plus" size={14} /> Tambah Data
            </button>
          </div>
        </div>

        {viewMode === 'calendar' ? renderCalendarView() : (
          <div className="overflow-auto flex-1 animate-fade max-h-[420px]">
            <table className="w-full text-sm text-left relative">
              <thead className="bg-slate-50 text-slate-500 text-xs font-bold uppercase border-b border-slate-100 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Site / Stasiun Terdampak</th>
                  <th className="px-4 py-3">RCA / Penyebab</th>
                  <th className="px-4 py-3">Downtime</th>
                  <th className="px-4 py-3">Uptime</th>
                  <th className="px-4 py-3">TTR</th>
                  <th className="px-4 py-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {!isLoading && displayData.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center py-16 text-slate-400">
                      <div className="flex flex-col items-center gap-2">
                        <Icon name="inbox" size={32} className="text-slate-300" />
                        <p className="text-sm font-medium">Belum ada data gangguan massal</p>
                      </div>
                    </td>
                  </tr>
                ) : displayData.map((g, i) => {
                  const done = isDone(g);
                  const isSelectedRow = selectedGamas?.id === g.id;

                  return (
                    <tr
                      key={g.id || i}
                      onClick={() => setSelectedGamas(isSelectedRow ? null : g)}
                      className={`cursor-pointer transition-colors ${isSelectedRow
                        ? 'bg-blue-50/80 border-l-4 border-l-blue-500'
                        : !done
                          ? 'hover:bg-slate-50/60 border-l-4 border-l-rose-400'
                          : 'hover:bg-slate-50/60 border-l-4 border-l-transparent'
                        }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="text-xs font-bold text-slate-700">{fmtDate(g.downtime || g.created_at)}</p>
                      </td>
                      <td className="px-4 py-3 max-w-[280px]">
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${done ? 'bg-slate-100' : 'bg-rose-100'} ${isSelectedRow ? 'bg-blue-200 text-blue-700' : ''}`}>
                            <Icon name={isSelectedRow ? 'eye' : 'radio'} size={13} className={isSelectedRow ? 'text-blue-600' : done ? 'text-slate-400' : 'text-rose-600'} />
                          </div>
                          <p className="text-xs font-bold text-slate-800 leading-relaxed">
                            {g.stasiun || '-'}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-[200px]">
                        <p className="text-xs text-slate-600 font-medium leading-relaxed">
                          {g.penyebab || g.rca || '-'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs text-slate-500 font-mono">
                          {fmtDate(g.downtime)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs text-slate-500 font-mono">
                          {fmtDate(g.uptime)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-bold font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md inline-block">
                          {calculateTTR(g.downtime, g.uptime)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap group">
                        <div className="flex items-center justify-center gap-2 min-h-[32px]">
                          {/* Status Badge */}
                          <div className="group-hover:hidden transition-all duration-200">
                            {done ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />Selesai
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 animate-pulse">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block" />Aktif
                              </span>
                            )}
                          </div>

                          {/* Action Buttons (Hidden by default, shown on hover) */}
                          <div className="hidden group-hover:flex items-center gap-1 animate-fade">
                            <button
                              onClick={(e) => { e.stopPropagation(); openModal(g); }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors bg-white border border-slate-200 shadow-sm"
                              title="Edit Data"
                            >
                              <Icon name="edit-3" size={12} />
                            </button>

                            {/* Resolve Button */}
                            {!done && (
                              <button
                                onClick={(e) => { e.stopPropagation(); openModal(g); }}
                                className="p-1.5 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors bg-white border border-slate-200 shadow-sm"
                                title="Resolve Gangguan"
                              >
                                <Icon name="check-circle" size={12} />
                              </button>
                            )}

                            {/* Delete Button */}
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeleteGamas(g.id); }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors bg-white border border-slate-200 shadow-sm"
                              title="Hapus Data"
                            >
                              <Icon name="trash-2" size={12} />
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>


      {/* â”€â”€ MODAL INPUT GAMAS â”€â”€ */}
      {showInputModal && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-950/70 animate-fade" onClick={() => !isSubmitting && setShowInputModal(false)}></div>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-[540px] overflow-hidden animate-modal border border-slate-100 relative z-10">
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-white">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Icon name="plus-circle" size={20} />
                </div>
                Input Log Gangguan Massal
              </h3>
              <button onClick={() => setShowInputModal(false)} className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-all">
                <Icon name="x" size={20} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 bg-slate-50/30">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="block text-sm font-bold text-slate-700">Stasiun Terdampak <span className="text-rose-500">*</span></label>
                  {formData.stasiun.length > 0 && (
                    <button
                      onClick={() => setFormData({ ...formData, stasiun: [] })}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 hover:bg-rose-50 px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 border border-transparent hover:border-rose-200"
                    >
                      <Icon name="rotate-ccw" size={12} /> Reset Pilihan
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {STATION_CHAIN.map(st => {
                    const isSelected = formData.stasiun.includes(st.name);
                    return (
                      <button
                        key={st.name}
                        onClick={() => handleStationToggle(st.name)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-xl border-2 transition-all ${isSelected
                          ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-sm'
                          : 'bg-white border-slate-200 text-slate-500 hover:border-blue-300 hover:text-blue-600'
                          }`}
                      >
                        {st.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">RCA / Penyebab / Keterangan</label>
                <textarea
                  value={formData.penyebab}
                  onChange={e => setFormData({ ...formData, penyebab: e.target.value })}
                  rows={2}
                  className="w-full text-sm p-3.5 bg-white border border-slate-200 rounded-xl focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all placeholder:text-slate-400"
                  placeholder="Deskripsikan penyebab gangguan secara detail..."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Waktu Mulai <span className="text-rose-500">*</span></label>
                  <input
                    type="datetime-local"
                    lang="en-GB"
                    value={formData.downtime}
                    onChange={e => setFormData({ ...formData, downtime: e.target.value })}
                    className="w-full text-sm p-3 bg-white border border-slate-200 rounded-xl focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Waktu Selesai</label>
                  <input
                    type="datetime-local"
                    lang="en-GB"
                    value={formData.uptime}
                    onChange={e => setFormData({ ...formData, uptime: e.target.value })}
                    className="w-full text-sm p-3 bg-white border border-slate-200 rounded-xl focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all text-slate-700"
                  />
                  <p className="text-[10px] text-slate-500 mt-1.5 font-medium">*Kosongkan jika gangguan masih aktif</p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
              <button onClick={() => setShowInputModal(false)} className="px-5 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors">
                Batal
              </button>
              <button
                onClick={handleSaveGamas}
                disabled={isSubmitting}
                className="px-6 py-2.5 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 hover:shadow-lg hover:shadow-blue-600/20 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
              >
                {isSubmitting ? <Icon name="loader" size={16} className="animate-spin" /> : <Icon name="save" size={16} />}
                Simpan Log
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
export default MonitoringGamasView;
export { MonitoringGamasView };
