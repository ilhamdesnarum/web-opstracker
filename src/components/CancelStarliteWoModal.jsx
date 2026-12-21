import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';
import { IKR_CANCEL_REASONS, cancelStarliteWoBatch } from '../services/partnerCancelService';

export default function CancelStarliteWoModal({
  isOpen,
  customers = [],
  onClose,
  onSuccess,
}) {
  const [selectedReason, setSelectedReason] = useState(IKR_CANCEL_REASONS[0].label);
  const [customNote, setCustomNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resultData, setResultData] = useState(null);

  useEffect(() => {
    if (!isOpen) {
      setResultData(null);
      setErrorMsg('');
      setCustomNote('');
      setIsSubmitting(false);
      return undefined;
    }
    setResultData(null);
    setErrorMsg('');
    setCustomNote('');
    setIsSubmitting(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow || 'auto';
    };
  }, [isOpen, customers]);

  if (!isOpen) return null;

  const finalNotes = customNote.trim()
    ? `${selectedReason} (${customNote.trim()})`
    : selectedReason;

  const stationsAffected = Array.from(
    new Set(customers.map(c => String(c.stasiun || '').trim()).filter(Boolean))
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (customers.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const res = await cancelStarliteWoBatch({
        items: customers.map(c => ({
          idPelanggan: c.idPelanggan || c.id_pelanggan,
          stasiun: c.stasiun || '',
        })),
        notes: finalNotes,
        dryRun: false,
      });
      setResultData(res);
      if (Array.isArray(res?.updatedIds) && res.updatedIds.length > 0 && onSuccess) {
        onSuccess(res.updatedIds, res);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat membatalkan WO di IKR Kit.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4">
      <div
        className="absolute inset-0 bg-slate-900/70 animate-fade"
        onClick={() => !isSubmitting && onClose(Boolean(resultData?.updatedIds?.length))}
      />
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl relative z-10 animate-modal overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-rose-600 to-rose-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
              <Icon name="x-circle" size={18} className="text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base leading-tight">
                Cancel WO Starlite IKR ({customers.length} Pelanggan)
              </h3>
              <p className="text-[11px] text-rose-100 mt-0.5">
                Eksekusi pembatalan langsung ke IKR Kit Starlite per stasiun
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(Boolean(resultData?.updatedIds?.length))}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white/90 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Info 2-step cancel */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed">
            <p className="font-bold flex items-center gap-1.5">
              <Icon name="info" size={14} className="text-amber-600 shrink-0" />
              Alur Pembatalan 2 Tahap Starlite
            </p>
            <p className="mt-1 text-amber-800/90">
              Aksi ini membatalkan WO yang sudah ter-dispatch ke Lead/Teknisi di <strong>IKR Kit</strong> dan menandai statusnya menjadi <strong>Sudah Cancel IKR Kit</strong> agar mudah difilter untuk eskalasi pembatalan final di Dashboard Mitra.
            </p>
            {stationsAffected.length > 0 && (
              <p className="mt-1.5 text-[11px] text-amber-800">
                Stasiun terkait: <strong>{stationsAffected.join(', ')}</strong> (login Lead hanya dilakukan 1x per stasiun saat tombol eksekusi diklik).
              </p>
            )}
          </div>

          {/* Daftar Pelanggan */}
          <div>
            <div className="text-xs font-bold text-slate-700 mb-1.5">
              Daftar Target ({customers.length})
            </div>
            <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/70">
              {customers.map(c => (
                <div key={c.idPelanggan || c.id_pelanggan} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-slate-800">{c.idPelanggan || c.id_pelanggan}</span>
                    <span className="mx-1.5 text-slate-300">|</span>
                    <span className="font-medium text-slate-700 truncate">{c.namaPelanggan || '-'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 font-semibold">
                      {c.stasiun || '-'}
                    </span>
                    {c.statusPartner && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 font-semibold">
                        {c.statusPartner}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!resultData ? (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Alasan Pembatalan Resmi Starlite IKR
                </label>
                <select
                  value={selectedReason}
                  onChange={(e) => setSelectedReason(e.target.value)}
                  disabled={isSubmitting}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  {IKR_CANCEL_REASONS.map(r => (
                    <option key={r.label} value={r.label}>{r.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Misal: Dikonfirmasi batal oleh pelanggan / request tim CS"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onClose(false)}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Membatalkan di IKR Kit...</span>
                    </>
                  ) : (
                    <>
                      <Icon name="x-circle" size={14} />
                      <span>Eksekusi Cancel WO IKR</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                  <div className="text-lg font-black text-emerald-700">{resultData.successCount || 0}</div>
                  <div className="text-[11px] font-bold text-emerald-800">Berhasil Cancel IKR Kit</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-center">
                  <div className="text-lg font-black text-rose-700">{resultData.failedCount || 0}</div>
                  <div className="text-[11px] font-bold text-rose-800">Gagal / Tidak Ada WO</div>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {(resultData.results || []).map((r, i) => (
                  <div key={`${r.idPelanggan}-${i}`} className="px-3 py-2 text-xs flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-800">{r.idPelanggan}</span>
                      <span className="ml-1.5 text-[10px] text-slate-500">({r.stasiun})</span>
                      <p className={`text-[11px] mt-0.5 ${r.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {r.message}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${r.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                      {r.ok ? 'OK' : 'Gagal'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

