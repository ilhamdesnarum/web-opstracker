import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import Icon from './Icon';

// ==========================================
function MassDeleteModal({ selectedData, onClose, onLocalPelangganDelete }) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'auto'; };
  }, []);

  const handleDeleteAll = async () => {
    setIsDeleting(true);
    setMessage(null);

    try {
      const deletedIds = selectedData.map(item => String(item.idPelanggan).trim().toUpperCase());
      const BATCH_SIZE = 100;
      for (let i = 0; i < deletedIds.length; i += BATCH_SIZE) {
        const batch = deletedIds.slice(i, i + BATCH_SIZE);
        const { error } = await supabase.from('data_pelanggan').delete().in('id_pelanggan', batch);
        if (error) throw error;
      }

      // 1. Eksekusi update lokal terlebih dahulu
      if (onLocalPelangganDelete) onLocalPelangganDelete(deletedIds);

      // Audit Trail Log ke activity_logs
      try {
        logActivity({
          module: 'Data Pelanggan',
          action: 'HAPUS_PELANGGAN',
          description: `Menghapus massal ${deletedIds.length} pelanggan dari sistem`,
          metadata: {
            totalPelanggan: deletedIds.length,
            deletedIds: deletedIds,
            sampelPelanggan: selectedData.slice(0, 10).map(p => ({ id: p.idPelanggan, nama: p.namaPelanggan }))
          }
        });
      } catch (logErr) {
        console.warn('Gagal mencatat log hapus massal:', logErr);
      }

      // 2. Beri jeda sedikit sebelum menutup modal agar React sempat me-render ulang tabel
      setTimeout(() => {
        setIsDeleting(false);
        onClose(false);
      }, 300);
    } catch (err) {
      console.error("Gagal menghapus data massal di Supabase:", err);
      setIsDeleting(false);
      setMessage({ type: 'error', text: err.message || 'Gagal menghapus data dari sistem.' });
    }
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 animate-fade" onClick={() => !isDeleting && onClose(false)}></div>

      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg relative z-10 animate-modal flex flex-col overflow-hidden">

        {isDeleting && (
          <div className="absolute inset-0 bg-white/95 z-50 flex flex-col items-center justify-center animate-fade">
            <div className="w-14 h-14 border-4 border-rose-100 border-t-rose-600 rounded-full animate-spin mb-4 shadow-md"></div>
            <h3 className="text-base font-bold text-slate-800">Menghapus {selectedData.length} Pelanggan...</h3>
            <p className="text-xs font-semibold text-slate-500 mt-2 flex items-center gap-2 animate-pulse">
              <Icon name="trash-2" size={12} className="animate-bounce" />
              Menghapus baris di Spreadsheet
            </p>
          </div>
        )}

        <div className="bg-rose-600 p-6 text-center relative overflow-hidden shrink-0">
          <div className="absolute top-0 right-0 opacity-10 transform translate-x-4 -translate-y-4">
            <Icon name="alert-triangle" size={120} className="text-white" />
          </div>
          <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-3 relative z-10 border border-white/30">
            <Icon name="trash-2" size={28} className="text-white" />
          </div>
          <h3 className="text-xl font-black text-white relative z-10 tracking-wide">Hapus Permanen?</h3>
          <p className="text-rose-100 text-xs mt-1 font-medium relative z-10">Tindakan ini tidak dapat dibatalkan.</p>
        </div>

        <div className="p-6 bg-slate-50 flex-1">
          {message && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-3 mb-4 text-rose-700 text-xs font-bold">
              <Icon name="alert-circle" size={16} className="shrink-0" /> {message.text}
            </div>
          )}

          <p className="text-sm text-slate-700 mb-4 font-medium text-center">
            Anda akan menghapus <span className="font-bold text-rose-600">{selectedData.length} pelanggan</span> berikut dari database:
          </p>

          <div className="bg-white border border-slate-200 rounded-xl max-h-48 overflow-y-auto custom-scrollbar p-2 shadow-inner">
            {selectedData.map((item, idx) => (
              <div key={idx} className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded-lg border-b border-slate-50 last:border-0">
                <div className="w-8 h-8 rounded bg-rose-50 text-rose-600 flex items-center justify-center font-bold text-xs shrink-0">
                  {idx + 1}
                </div>
                <div className="overflow-hidden">
                  <p className="text-xs font-bold text-slate-800 truncate">{item.namaPelanggan}</p>
                  <p className="text-[10px] text-slate-500 font-mono truncate">{item.idPelanggan} | {item.stasiun}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 border-t border-slate-200 bg-white flex justify-end gap-3 shrink-0 shadow-[0_-10px_15px_-3px_rgba(0,0,0,0.05)] z-20">
          <button onClick={() => !isDeleting && onClose(false)} disabled={isDeleting} className="px-6 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-50">Batal</button>
          <button onClick={handleDeleteAll} disabled={isDeleting} className="px-8 py-2.5 text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-lg shadow-rose-500/30 transition-all transform active:scale-95 disabled:opacity-50 flex items-center">
            <Icon name="trash-2" size={16} className="mr-2" /> Ya, Hapus Data
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default MassDeleteModal;
