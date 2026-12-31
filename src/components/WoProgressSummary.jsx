import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { formatDirectImageUrl, getGoogleDriveThumbnailUrl } from '../utils';

export default function WoProgressSummary({ progress, mobile = false }) {
  const dialogRef = useRef(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [usedFallback, setUsedFallback] = useState(false);
  const [imageSrc, setImageSrc] = useState('');
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!previewOpen || !dialog) return;
    setImageFailed(false);
    setUsedFallback(false);
    setImageSrc(formatDirectImageUrl(progress.photo));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [previewOpen, progress?.photo]);
  if (!progress || ['none', 'completed'].includes(progress.state)) return null;
  const wrapper = mobile ? 'ml-6 text-[11px]' : 'text-[11px]';
  if (progress.state !== 'progress') {
    const message = progress.state === 'ambiguous'
      ? 'Ada beberapa WO aktif terkait. Pilih ID penugasan untuk melihat progres.'
      : progress.state === 'unavailable'
        ? 'Data WO terkait belum tersedia. Muat ulang untuk memeriksa progres.'
        : 'Penanda progres WO tidak sesuai. Perlu pemeriksaan data.';
    return <div className={`${wrapper} text-amber-800 leading-snug`} role="status">{message}</div>;
  }
  return (
    <>
    <div className={`${wrapper} flex flex-col gap-1 leading-snug text-slate-700`}>
      <div className="flex items-start gap-1.5">
        <Icon name="clipboard" size={12} className="text-slate-400 shrink-0 mt-0.5" />
        <div className="min-w-0 break-words whitespace-normal">
          <span className="text-slate-500">Update Lapangan: </span>
          <span className="font-medium">{progress.text || 'Keterangan progres belum tersedia.'}</span>
        </div>
      </div>
      {progress.reschedule && <div>Jadwal Ulang: <span className="font-medium">{progress.reschedule}</span></div>}
      <div className="text-slate-500">Pembaruan Progres: {progress.timeLabel}</div>
      {progress.photo && (
        <button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex items-center gap-1 text-blue-700 underline underline-offset-2 w-fit py-1 cursor-pointer">
          <Icon name="image" size={12} /> Lihat Bukti Kunjungan
        </button>
      )}
    </div>
    <dialog
      ref={dialogRef}
      aria-label="Foto Bukti Kunjungan"
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] p-0 rounded-xl border border-slate-200 bg-white shadow-xl backdrop:bg-slate-950/70"
      onCancel={() => setPreviewOpen(false)}
      onClose={() => setPreviewOpen(false)}
      onClick={event => { if (event.target === dialogRef.current) setPreviewOpen(false); }}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
        <h3 className="text-sm font-semibold text-slate-800">Foto Bukti Kunjungan</h3>
        <button type="button" autoFocus onClick={() => setPreviewOpen(false)} aria-label="Tutup pratinjau foto" className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
          <Icon name="x" size={20} />
        </button>
      </div>
      <div className="bg-slate-50 overflow-auto p-3 max-h-[75dvh]">
        {imageFailed ? (
          <p role="status" className="text-sm text-slate-600 p-6 text-center">Foto gagal dimuat. Periksa koneksi atau izin akses foto.</p>
        ) : previewOpen && (
          <img src={imageSrc || undefined} alt="Bukti kunjungan teknisi" className="block mx-auto max-w-full max-h-[70dvh] object-contain" onError={() => {
            const fallback = getGoogleDriveThumbnailUrl(progress.photo);
            if (!usedFallback && fallback && fallback !== imageSrc) {
              setUsedFallback(true);
              setImageSrc(fallback);
            } else setImageFailed(true);
          }} />
        )}
      </div>
    </dialog>
    </>
  );
}
