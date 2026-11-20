import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';

export default function WhatsNewModal({ onClose, onTryFeature }) {
  const [dontShowAgain, setDontShowAgain] = useState(true);

  // Close with Esc
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose(dontShowAgain);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, dontShowAgain]);

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 animate-fade">
      <div className="bg-white rounded-2xl shadow-2xl shadow-slate-950/40 w-full max-w-[490px] flex flex-col relative z-10 animate-modal overflow-hidden border-0 outline-none">
        {/* HEADER MODAL COMPACT */}
        <div className="relative px-4 py-3 sm:px-5 sm:py-3.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 text-white overflow-hidden shrink-0">
          <div className="absolute -top-10 -right-10 w-36 h-36 rounded-full bg-white/10 blur-xl pointer-events-none"></div>
          <div className="absolute -bottom-8 -left-8 w-28 h-28 rounded-full bg-indigo-400/20 blur-lg pointer-events-none"></div>

          <div className="relative z-10">
            <div className="flex items-center justify-between mb-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-white/20 border border-white/20 text-white tracking-wide shadow-xs">
                <Icon name="sparkles" size={11} className="text-amber-300" />
                <span>Pembaruan v2.8</span>
              </span>
              <button
                type="button"
                onClick={() => onClose(dontShowAgain)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-all cursor-pointer"
                title="Tutup (Esc)"
              >
                <Icon name="x" size={15} />
              </button>
            </div>

            <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
              Apa yang Baru di OpsTracker?
            </h2>
            <p className="text-[11px] sm:text-xs text-blue-100/90 font-medium mt-0.5 leading-relaxed">
              Ringkasan 3 pembaruan utama operasional OpsTracker:
            </p>
          </div>
        </div>

        {/* BODY MODAL: 3 FITUR UTAMA ULTRA-COMPACT */}
        <div className="p-3 sm:p-3.5 space-y-2 overflow-y-auto max-h-[58vh] bg-slate-50/50">
          {/* FITUR 1: Integrasi Broadcast CS */}
          <div
            onClick={() => onTryFeature('database', dontShowAgain)}
            className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-blue-50/50 via-white to-white border border-blue-100/80 hover:border-blue-300 hover:shadow-xs transition-all cursor-pointer group"
            title="Buka Data Pelanggan untuk melihat riwayat Broadcast CS"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                <Icon name="message-square" size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                  <h3 className="text-xs sm:text-[13px] font-bold text-slate-800 tracking-tight group-hover:text-blue-600 transition-colors">
                    Integrasi Broadcast CS
                  </h3>
                  <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider bg-blue-100/80 text-blue-700">
                    Data Pelanggan
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Tracking respon WhatsApp CS Pusat (Terkirim, Mau Lanjut, dll.), filter cepat, dan pop-up riwayat chat lengkap.
                </p>
              </div>
            </div>
          </div>

          {/* FITUR 2: Integrasi Follow Up Pelanggan */}
          <div
            onClick={() => onTryFeature('database', dontShowAgain)}
            className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-orange-50/50 via-white to-white border border-orange-100/80 hover:border-orange-300 hover:shadow-xs transition-all cursor-pointer group"
            title="Buka Data Pelanggan untuk memonitor Follow Up Pelanggan"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-orange-500 to-amber-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                <Icon name="phone-call" size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                  <h3 className="text-xs sm:text-[13px] font-bold text-slate-800 tracking-tight group-hover:text-orange-600 transition-colors">
                    Integrasi Follow Up Pelanggan
                  </h3>
                  <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider bg-orange-100/80 text-orange-800">
                    Pelanggan Isolir
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Sinkronisasi catatan reminder isolir dari Vendor Management, filter follow up, serta copy template pesan reminder WhatsApp.
                </p>
              </div>
            </div>
          </div>

          {/* FITUR 3: Pembaruan UI di Data Pelanggan */}
          <div
            onClick={() => onTryFeature('database', dontShowAgain)}
            className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-emerald-50/50 via-white to-white border border-emerald-100/80 hover:border-emerald-300 hover:shadow-xs transition-all cursor-pointer group"
            title="Lihat pembaruan tampilan di Data Pelanggan"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                <Icon name="layout" size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                  <h3 className="text-xs sm:text-[13px] font-bold text-slate-800 tracking-tight group-hover:text-emerald-600 transition-colors">
                    Pembaruan UI di Data Pelanggan
                  </h3>
                  <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100/80 text-emerald-700">
                    Desain Baru
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Badge status DISMANTLE lebih ringkas, ukuran pill filter seragam, dan indikator sinkronisasi satu baris yang rapi.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* FOOTER MODAL COMPACT */}
        <div className="px-4 py-2.5 sm:px-5 sm:py-3 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-600 font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
            <span>Jangan tampilkan lagi</span>
          </label>

          <div className="flex items-center gap-1.5 justify-end">
            <button
              type="button"
              onClick={() => onClose(dontShowAgain)}
              className="px-3.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold rounded-lg transition-all cursor-pointer shadow-2xs"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => onTryFeature('database', dontShowAgain)}
              className="px-4 py-1.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 hover:opacity-95 text-white text-xs font-bold rounded-lg shadow-sm shadow-indigo-500/20 transition-all flex items-center gap-1 cursor-pointer"
            >
              <span>Buka Data Pelanggan</span>
              <Icon name="arrow-right" size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

