import React, { useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import Icon from './Icon';

function MassUpdateModal({ selectedData, onClose, onLocalPelangganUpdate, currentUser }) {
  const todayDateStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const activeUser = useMemo(() => {
    if (currentUser) return currentUser;
    try {
      const stored = localStorage.getItem('otas_user');
      return stored ? JSON.parse(stored) : null;
    } catch { return null; }
  }, [currentUser]);
  const activeReporter = useMemo(() => {
    if (!activeUser) return 'Superuser';
    if (activeUser.name || activeUser.nama_lengkap) return activeUser.name || activeUser.nama_lengkap;
    if (activeUser.username) return activeUser.username.startsWith('@') ? activeUser.username : `@${activeUser.username}`;
    return 'Superuser';
  }, [activeUser]);

  const [bulkData, setBulkData] = useState(() =>
    selectedData.map(item => ({
      ...item,
      idPelanggan: item.idPelanggan || '',
      namaPelanggan: item.namaPelanggan || '',
      stasiun: item.stasiun || '',
      aktivasi: item.aktivasi || ''
    }))
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [message, setMessage] = useState(null);

  // STATE UNTUK MENGONTROL DROPDOWN MANA YANG SEDANG TERBUKA DAN POSISINYA
  const [openDropdownIdx, setOpenDropdownIdx] = useState(null);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, bottom: 0, left: 0, width: 0, maxHeight: 300, openUp: false });

  // OPSI STATUS DENGAN WARNA CUSTOM (SESUAI REQUEST)
  const statusOptions = [
    { value: 'Sudah', label: 'Aktif (Sudah)', bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', icon: 'check-circle' },
    { value: 'Belum', label: 'Waiting (Belum Aktif)', bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', icon: 'clock' },
    { value: 'Pending', label: 'Pending', bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', icon: 'hourglass' },
    { value: 'Suspend', label: 'Suspend', bg: 'bg-orange-50', text: 'text-orange-600', border: 'border-orange-200', icon: 'pause-circle' },
    { value: 'Ready To Dismantle', label: 'Ready To Dismantle', bg: 'bg-orange-50', text: 'text-orange-800', border: 'border-orange-200', icon: 'alert-triangle' },
    { value: 'Dismantled', label: 'Dismantled', bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300', icon: 'x-circle' },
    { value: 'Kendala', label: 'Kendala', bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', icon: 'alert-circle' }
  ];

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'auto'; };
  }, []);

  const justOpenedRef = useRef(false);

  const handleToggleDropdown = (idx, e) => {
    if (isSaving) return;
    if (openDropdownIdx === idx) {
      setOpenDropdownIdx(null);
      return;
    }

    const targetEl = e.currentTarget;
    const rect = targetEl.getBoundingClientRect();
    const zoom = parseFloat(window.getComputedStyle(document.body).zoom) || 1;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    // Buka ke atas jika ruang di bawah tombol kurang dari 280px dan ruang atas lebih luas
    const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;

    const adjustedLeft = rect.left / zoom;
    const adjustedWidth = rect.width / zoom;
    const adjustedTop = (rect.bottom + 4) / zoom;
    const adjustedBottom = (window.innerHeight - rect.top + 4) / zoom;
    const maxH = Math.max(160, Math.min(320, (openUp ? spaceAbove - 20 : spaceBelow - 20) / zoom));

    setDropdownPos({
      top: adjustedTop,
      bottom: adjustedBottom,
      left: adjustedLeft,
      width: adjustedWidth,
      maxHeight: maxH,
      openUp
    });
    setOpenDropdownIdx(idx);
    justOpenedRef.current = true;
    setTimeout(() => { justOpenedRef.current = false; }, 250);
  };

  useEffect(() => {
    if (openDropdownIdx === null) return;
    const handleScrollOrResize = (e) => {
      if (justOpenedRef.current) return;
      if (e && e.target && e.target.classList && e.target.classList.contains('custom-scrollbar')) return;
      setOpenDropdownIdx(null);
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openDropdownIdx]);

  const handleInputChange = (index, field, value) => {
    const newData = [...bulkData];
    newData[index][field] = value;
    setBulkData(newData);
  };

  const applyToAll = (value) => {
    const newData = bulkData.map(item => ({ ...item, aktivasi: value }));
    setBulkData(newData);
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    setMessage(null);

    const finalBulkData = bulkData.map(item => {
      const finalAktivasi = item.aktivasi;
      const aktUp = String(finalAktivasi || '').trim().toUpperCase();
      const isPending = aktUp === 'PENDING';
      const isKendala = aktUp === 'KENDALA';
      const isSuspend = aktUp === 'SUSPEND';
      const isPostActivation =
        aktUp === 'AKTIF' ||
        aktUp === 'SUDAH' ||
        aktUp === 'SUSPEND' ||
        aktUp === 'DISMANTLED' ||
        aktUp === 'DISMANTLE' ||
        aktUp === 'DISMANTLING' ||
        aktUp.includes('READY');
      return {
        ...item,
        ikr: isPostActivation ? 'Sudah' : item.aktivasi,
        issueKendala: isKendala ? (item.issueKendala || item.catatan || null) : null,
        reporterKendala: isKendala ? (item.reporterKendala || item.reporter_kendala || activeReporter) : null,
        tanggalKendala: isKendala ? (item.tanggalKendala || item.tanggal_kendala || todayDateStr) : null,
        reporter_kendala: isKendala ? (item.reporterKendala || item.reporter_kendala || activeReporter) : null,
        tanggal_kendala: isKendala ? (item.tanggalKendala || item.tanggal_kendala || todayDateStr) : null,
        catatanPending: isPending ? (item.catatanPending || item.catatan_pending || item.catatan || null) : null,
        catatan_pending: isPending ? (item.catatanPending || item.catatan_pending || item.catatan || null) : null,
        reporterPending: isPending ? (item.reporterPending || item.reporter_pending || activeReporter) : null,
        reporter_pending: isPending ? (item.reporterPending || item.reporter_pending || activeReporter) : null,
        tanggalPending: isPending ? (item.tanggalPending || item.tanggal_pending || todayDateStr) : null,
        tanggal_pending: isPending ? (item.tanggalPending || item.tanggal_pending || todayDateStr) : null,
        catatanSuspend: isSuspend ? (item.catatanSuspend || item.catatan_suspend || null) : null,
        catatan_suspend: isSuspend ? (item.catatanSuspend || item.catatan_suspend || null) : null,
        reporterSuspend: isSuspend ? (item.reporterSuspend || item.reporter_suspend || activeReporter) : null,
        reporter_suspend: isSuspend ? (item.reporterSuspend || item.reporter_suspend || activeReporter) : null,
        tanggalSuspend: isSuspend ? (item.tanggalSuspend || item.tanggal_suspend || todayDateStr) : null,
        tanggal_suspend: isSuspend ? (item.tanggalSuspend || item.tanggal_suspend || todayDateStr) : null,
        catatan: item.catatan || null
      };
    });

    // Update langsung ke Supabase
    try {
      for (const it of finalBulkData) {
        let finalAktivasi = it.aktivasi;
        let finalIkr = it.ikr;
        const aktUp = String(finalAktivasi || '').trim().toUpperCase();
        if (finalAktivasi === 'Waiting') { finalAktivasi = 'Belum'; finalIkr = 'Belum'; }
        else if (finalAktivasi === 'Aktif') { finalAktivasi = 'Sudah'; finalIkr = 'Sudah'; }
        else if (
          aktUp === 'SUDAH' ||
          aktUp === 'SUSPEND' ||
          aktUp === 'DISMANTLED' ||
          aktUp === 'DISMANTLE' ||
          aktUp === 'DISMANTLING' ||
          aktUp.includes('READY')
        ) {
          finalIkr = 'Sudah';
        }
        const isPending = aktUp === 'PENDING';
        const isKendala = aktUp === 'KENDALA';
        const isSuspend = aktUp === 'SUSPEND';

        const sbUpdatePayload = {
          status_aktivasi: finalAktivasi,
          status_ikr: finalIkr,
          issue_kendala: isKendala ? (it.issueKendala || null) : null,
          reporter_kendala: isKendala ? (it.reporterKendala || activeReporter) : null,
          tanggal_kendala: isKendala ? (it.tanggalKendala || todayDateStr) : null,
          catatan_pending: isPending ? (it.catatanPending || null) : null,
          reporter_pending: isPending ? (it.reporterPending || activeReporter) : null,
          tanggal_pending: isPending ? (it.tanggalPending || todayDateStr) : null,
          catatan_suspend: isSuspend ? (it.catatanSuspend || null) : null,
          reporter_suspend: isSuspend ? (it.reporterSuspend || activeReporter) : null,
          tanggal_suspend: isSuspend ? (it.tanggalSuspend || todayDateStr) : null
        };

        let { error: sbErr } = await supabase.from('data_pelanggan').update(sbUpdatePayload).eq('id_pelanggan', it.idPelanggan);
        if (sbErr && (sbErr.code === '42703' || String(sbErr.message || '').includes('catatan_suspend') || String(sbErr.message || '').includes('reporter_suspend'))) {
          const fallbackSb = { ...sbUpdatePayload };
          delete fallbackSb.catatan_suspend;
          delete fallbackSb.reporter_suspend;
          delete fallbackSb.tanggal_suspend;
          const retry = await supabase.from('data_pelanggan').update(fallbackSb).eq('id_pelanggan', it.idPelanggan);
          sbErr = retry.error;
        }
        if (sbErr) throw sbErr;
      }

      setIsSaving(false);
      setIsSuccess(true);
      if (onLocalPelangganUpdate) onLocalPelangganUpdate(finalBulkData);

      // Audit Trail Log ke activity_logs
      try {
        logActivity({
          module: 'Data Pelanggan',
          action: 'MASS_UPDATE_PELANGGAN',
          description: `Mengubah status massal ${finalBulkData.length} pelanggan`,
          metadata: {
            totalPelanggan: finalBulkData.length,
            daftarPelanggan: finalBulkData.map(p => ({
              idPelanggan: p.idPelanggan,
              namaPelanggan: p.namaPelanggan,
              statusAktivasi: p.aktivasi,
              issueKendala: p.issueKendala || null,
              catatan: p.catatan || null
            }))
          }
        });
      } catch (logErr) {
        console.warn('Gagal mencatat log mass update pelanggan:', logErr);
      }
      setTimeout(() => onClose(false), 1500);
    } catch (err) {
      console.error('Supabase mass update error:', err);
      setIsSaving(false);
      setMessage({ type: 'error', text: err.message || 'Gagal memproses perubahan data massal.' });
    }
  };

  return (
    <>
      {ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/70 animate-fade" onClick={() => !isSaving && onClose(false)}></div>

          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl relative z-10 animate-modal flex flex-col h-[85vh] overflow-hidden">

            {isSaving && !isSuccess && (
              <div className="absolute inset-0 bg-white/95 z-50 flex flex-col items-center justify-center animate-fade">
                <div className="w-14 h-14 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin mb-4 shadow-md"></div>
                <h3 className="text-base font-bold text-slate-800">Menyimpan Status {bulkData.length} Pelanggan...</h3>
              </div>
            )}

            {isSuccess && (
              <div className="absolute inset-0 bg-emerald-500/95 z-50 flex flex-col items-center justify-center animate-fade text-white">
                <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-2xl mb-4 animate-bounce">
                  <Icon name="check" size={40} className="text-emerald-500" />
                </div>
                <h3 className="text-xl font-black mb-1">Berhasil Disimpan!</h3>
                <p className="text-emerald-100 font-medium">Status {bulkData.length} pelanggan telah diperbarui.</p>
              </div>
            )}

            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-800 text-white shrink-0">
              <h2 className="text-lg font-bold flex items-center"><Icon name="layers" size={20} className="mr-2 text-rose-400" /> Update Status Massal ({bulkData.length} Pelanggan)</h2>
              <button onClick={() => !isSaving && onClose(false)} disabled={isSaving} className="p-2 text-slate-400 hover:text-white transition-colors"><Icon name="x" size={20} /></button>
            </div>

            <div className="bg-rose-50/50 p-4 border-b border-rose-100 shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                {message && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-3 mb-2 text-rose-700 text-xs font-bold">
                    <Icon name="alert-circle" size={16} className="shrink-0" /> {message.text}
                  </div>
                )}
                <p className="text-xs text-slate-600 font-medium flex items-center gap-2"><Icon name="info" size={14} className="text-rose-500 shrink-0" /> Ubah status pelanggan yang dipilih.</p>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 shrink-0 bg-white p-2 rounded-lg border border-slate-200 shadow-sm w-full sm:w-auto">
                <span className="text-[10px] font-bold text-slate-400 uppercase sm:ml-2 mb-1 sm:mb-0">Set Semua Ke:</span>
                <div className="flex w-full sm:w-auto gap-1.5 flex-wrap">
                  <button onClick={() => applyToAll('Pending')} className="flex-1 sm:flex-none px-1.5 sm:px-3 py-1.5 bg-blue-50 text-blue-700 text-[10px] sm:text-xs font-bold rounded hover:bg-blue-100 transition-colors border border-blue-200 text-center">Pending</button>
                  <button onClick={() => applyToAll('Ready To Dismantle')} className="flex-1 sm:flex-none px-1.5 sm:px-3 py-1.5 bg-orange-50 text-orange-800 text-[10px] sm:text-xs font-bold rounded hover:bg-orange-100 transition-colors border border-orange-200 text-center">Ready to Dismantle</button>
                  <button onClick={() => applyToAll('Dismantled')} className="flex-1 sm:flex-none px-1.5 sm:px-3 py-1.5 bg-slate-100 text-slate-700 text-[10px] sm:text-xs font-bold rounded hover:bg-slate-200 transition-colors border border-slate-300 text-center">Dismantled</button>
                  <button onClick={() => applyToAll('Kendala')} className="flex-1 sm:flex-none px-1.5 sm:px-3 py-1.5 bg-rose-50 text-rose-700 text-[10px] sm:text-xs font-bold rounded hover:bg-rose-100 transition-colors border border-rose-200 text-center">Kendala</button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-auto custom-scrollbar p-0 sm:p-4 bg-slate-50 pb-32">

              {/* === MOBILE LIST VIEW (CARD) === */}
              <div className="md:hidden flex flex-col gap-2 p-3">
                {bulkData.map((row, idx) => {
                  const currentOpt = statusOptions.find(opt => opt.value === row.aktivasi) || {
                    label: '-- Pilih Status --', bg: 'bg-slate-50', text: 'text-slate-500', border: 'border-slate-200', icon: 'help-circle'
                  };

                  return (
                    <div key={idx} className="bg-white rounded-xl shadow-sm border border-slate-200 p-3 flex flex-col gap-2">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-bold text-slate-800 text-xs">{row.namaPelanggan || 'Tanpa Nama'}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{row.idPelanggan} &bull; {String(row.stasiun).charAt(0).toUpperCase() + String(row.stasiun).slice(1).toLowerCase()}</div>
                        </div>
                      </div>

                      <div className="mt-1 relative z-10">
                        <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">Update Ke:</div>
                        <div
                          onClick={(e) => handleToggleDropdown(idx, e)}
                          className={`w-full min-h-[40px] px-3 py-2 flex items-center justify-between cursor-pointer rounded-lg border transition-colors ${currentOpt.bg} ${currentOpt.text} ${currentOpt.border} ${isSaving ? 'opacity-50' : 'hover:ring-2 hover:ring-inset hover:ring-blue-500/20'}`}
                        >
                          <div className="flex items-center gap-2 font-bold text-xs">
                            <Icon name={currentOpt.icon} size={14} />
                            {currentOpt.label}
                          </div>
                          <Icon name={openDropdownIdx === idx ? "chevron-up" : "chevron-down"} size={14} className="opacity-70" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* === DESKTOP TABLE VIEW === */}
              <div className="hidden md:block bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <table className="w-full text-sm text-left whitespace-nowrap table-fixed">
                  <thead className="bg-slate-50 text-slate-600 font-bold sticky top-0 z-20 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 w-12 text-center border-r border-slate-300">No</th>
                      <th className="px-4 py-3 w-32 border-r border-slate-300">ID Pelanggan</th>
                      <th className="px-4 py-3 min-w-[200px] border-r border-slate-300">Nama Pelanggan</th>
                      <th className="px-4 py-3 w-32 border-r border-slate-300">Stasiun</th>
                      <th className="px-4 py-3 min-w-[220px]">Update Status Baru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {bulkData.map((row, idx) => {
                      const currentOpt = statusOptions.find(opt => opt.value === row.aktivasi) || {
                        label: '-- Pilih Status --', bg: 'bg-slate-50', text: 'text-slate-500', border: 'border-slate-200', icon: 'help-circle'
                      };

                      return (
                        <tr key={idx} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-3 text-center text-slate-400 font-mono border-r border-slate-100 bg-slate-50">{idx + 1}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-600 border-r border-slate-100 bg-slate-50">{row.idPelanggan}</td>
                          <td className="px-4 py-3 font-bold text-slate-700 border-r border-slate-100 bg-slate-50 truncate">{row.namaPelanggan}</td>
                          <td className="px-4 py-3 text-slate-600 border-r border-slate-100 bg-slate-50 truncate">{String(row.stasiun).charAt(0).toUpperCase() + String(row.stasiun).slice(1).toLowerCase()}</td>

                          <td className={`p-0 relative border-l-2 ${row.aktivasi ? 'border-blue-500' : 'border-transparent'}`}>
                            <div
                              onClick={(e) => handleToggleDropdown(idx, e)}
                              className={`w-full h-full min-h-[46px] px-4 py-2 flex items-center justify-between cursor-pointer transition-colors ${currentOpt.bg} ${currentOpt.text} ${isSaving ? 'opacity-50 cursor-not-allowed' : 'hover:ring-2 hover:ring-inset hover:ring-blue-500/20'}`}
                            >
                              <div className="flex items-center gap-2 font-bold text-xs">
                                <Icon name={currentOpt.icon} size={14} />
                                {currentOpt.label}
                              </div>
                              <Icon name={openDropdownIdx === idx ? "chevron-up" : "chevron-down"} size={14} className="opacity-70" />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex justify-end gap-2 sm:gap-3 shrink-0 shadow-[0_-10px_15px_-3px_rgba(0,0,0,0.05)] z-20">
              <button onClick={() => !isSaving && onClose(false)} disabled={isSaving} className="px-4 sm:px-6 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-lg sm:rounded-xl transition-colors disabled:opacity-50">Batal</button>
              <button onClick={handleSaveAll} disabled={isSaving} className="px-4 sm:px-8 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg sm:rounded-xl shadow-lg shadow-rose-500/30 transition-all transform active:scale-95 disabled:opacity-50 flex items-center">
                <Icon name="check-square" size={16} className="mr-1.5 sm:mr-2 w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden sm:inline">Terapkan Status Massal</span><span className="sm:hidden">Update Semua</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* PORTAL DROPDOWN STATUS MASSAL (LANGSUNG KE DOCUMENT.BODY AGAR BEBAS DARI STACKING CONTEXT & OVERFLOW-HIDDEN) */}
      {openDropdownIdx !== null && !isSaving && ReactDOM.createPortal(
        <>
          <div
            className="fixed inset-0 z-[10005]"
            onClick={(e) => { e.stopPropagation(); setOpenDropdownIdx(null); }}
          />
          <div
            style={{
              position: 'fixed',
              top: dropdownPos.openUp ? 'auto' : `${dropdownPos.top}px`,
              bottom: dropdownPos.openUp ? `${dropdownPos.bottom}px` : 'auto',
              left: `${dropdownPos.left}px`,
              width: `${Math.max(220, dropdownPos.width)}px`,
              maxHeight: `${dropdownPos.maxHeight || 300}px`,
              zIndex: 10006
            }}
            className="bg-white border border-slate-200 shadow-2xl rounded-xl py-1.5 overflow-y-auto animate-fade custom-scrollbar portal-dropdown-menu"
          >
            {statusOptions.map((opt, i) => (
              <div
                key={i}
                onClick={(e) => {
                  e.stopPropagation();
                  handleInputChange(openDropdownIdx, 'aktivasi', opt.value);
                  setOpenDropdownIdx(null);
                }}
                className="px-4 py-2.5 cursor-pointer transition-colors flex items-center justify-between hover:bg-slate-50 group/opt"
              >
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-lg border ${opt.bg} ${opt.border} ${opt.text}`}>
                    <Icon name={opt.icon} size={12} />
                  </div>
                  <span className={`text-xs font-bold ${bulkData[openDropdownIdx]?.aktivasi === opt.value ? 'text-slate-800' : 'text-slate-600 group-hover/opt:text-slate-800'}`}>
                    {opt.label}
                  </span>
                </div>
                {bulkData[openDropdownIdx]?.aktivasi === opt.value && <Icon name="check" size={14} className="text-blue-600" />}
              </div>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}



export default MassUpdateModal;
