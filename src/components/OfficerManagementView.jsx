import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import Icon from './Icon';

function OfficerFormModal({ type, data, unassignedList, stations, onClose, onSave }) {
  const [showHints, setShowHints] = useState(false);
  const [isStationOpen, setIsStationOpen] = useState(false);
  const [isJabatanOpen, setIsJabatanOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false); // State baru untuk dropdown Status

  // --- STATE UNTUK ANIMASI LOADING & ERROR SINKRONISASI ---
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [form, setForm] = useState({
    id: data?.id || null,
    nama: data?.nama || '',
    username: data?.username || '',
    stasiun: data?.stasiun || stations[0],
    jabatan: data?.jabatan || 'Teknisi',
    status: data?.status || 'Masuk' // Default backend pakai 'Masuk'
  });

  // Tampilkan semua jika tidak ada pencarian, filter jika mengetik
  const filteredSuggestions = useMemo(() => {
    if (!form.nama) return unassignedList;
    return unassignedList.filter(u => u.nama.toLowerCase().includes(form.nama.toLowerCase()));
  }, [form.nama, unassignedList]);

  // Dropdown Custom yang diselaraskan dengan style Data Pelanggan
  const CustomSelect = ({ label, value, options, onSelect, isOpen, setIsOpen, disabled }) => (
    <div className={`relative ${isOpen ? 'z-[9999]' : 'z-10'}`}>
      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">{label} <span className="text-rose-500">*</span></label>
      {isOpen && <div className="fixed inset-0 z-[105]" onClick={() => setIsOpen(false)}></div>}

      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`w-full p-2.5 bg-white border ${isOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-300'} rounded-lg text-sm font-medium text-slate-700 flex justify-between items-center transition-all shadow-sm relative z-[106] ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span>{value}</span>
        <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={16} className="text-slate-400" />
      </div>

      {isOpen && !disabled && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-lg py-1 z-[110] animate-dropdown">
          <div className="max-h-56 overflow-y-auto custom-scrollbar">
            {options.map(opt => (
              <div
                key={opt}
                onClick={() => { onSelect(opt); setIsOpen(false); }}
                className={`px-3 py-2 cursor-pointer hover:bg-slate-50 text-sm transition-all flex items-center justify-between ${value === opt ? 'text-blue-700 font-bold bg-blue-50/50' : 'text-slate-600 font-medium'}`}
              >
                <span>{opt}</span>
                {value === opt && <Icon name="check" size={14} className="text-blue-600" />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const handleSaveSubmit = () => {
    onSave(form);
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6">
      <div className="absolute inset-0 bg-slate-950/70 animate-fade" onClick={() => !isSaving && onClose()}></div>

      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl relative z-10 animate-modal flex flex-col border border-slate-100">

        {isSaving && (
          <div className="absolute inset-0 bg-white/95 z-50 flex flex-col items-center justify-center animate-fade rounded-2xl">
            <div className="w-14 h-14 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin mb-4 shadow-md"></div>
            <h3 className="text-base font-bold text-slate-800">
              {type === 'add' ? 'Menyimpan Petugas Baru...' : 'Menyimpan Perubahan...'}
            </h3>
            <p className="text-xs font-semibold text-slate-500 mt-2 flex items-center gap-2 animate-pulse">
              <Icon name="refresh-cw" size={12} className="animate-spin" />
              Mensinkronisasi data dengan server
            </p>
          </div>
        )}

        {/* Header Modal */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-white rounded-t-2xl shrink-0 relative z-20">
          <h2 className="text-[20px] font-bold text-slate-800 flex items-center tracking-tight">
            <Icon name={type === 'add' ? "user-plus" : "edit"} size={22} className="mr-2.5 text-blue-600" />
            {type === 'add' ? 'Tambah Petugas Baru' : 'Edit Data Petugas'}
          </h2>
          <button onClick={onClose} disabled={isSaving} className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50">
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Body Modal */}
        <div className="p-6 space-y-5 flex-1 bg-slate-50/30 overflow-visible relative z-[30]">

          {saveError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3 mb-4 animate-fade">
              <Icon name="alert-circle" size={18} className="text-rose-500 shrink-0 mt-0.5" />
              <p className="text-xs font-medium leading-relaxed text-rose-700">{saveError}</p>
            </div>
          )}

          {type === 'add' && !saveError && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-3 mb-2">
              <Icon name="info" size={18} className="text-blue-500 shrink-0 mt-0.5" />
              <p className="text-xs text-blue-700 leading-relaxed">
                Lengkapi form di bawah ini untuk menambahkan data penempatan petugas baru ke dalam sistem.
              </p>
            </div>
          )}

          {type === 'add' ? (
            <div className={`relative ${showHints ? 'z-[9999]' : 'z-20'}`}>
              <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                Nama Lengkap <span className="text-rose-500">*</span>
              </label>

              {showHints && <div className="fixed inset-0 z-[60]" onClick={() => setShowHints(false)}></div>}

              <div className="relative z-[70]">
                <Icon name="search" size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" />
                <input
                  type="text" value={form.nama}
                  onChange={e => {
                    setForm({ ...form, nama: e.target.value, id: null, username: '' });
                    setShowHints(true);
                  }}
                  onFocus={() => setShowHints(true)}
                  disabled={isSaving}
                  className={`w-full pl-9 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-sm ${isSaving ? 'opacity-50 cursor-not-allowed' : ''}`}
                  placeholder="Pilih atau ketik nama teknisi..."
                />
              </div>

              {showHints && !isSaving && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-lg overflow-hidden z-[80] animate-dropdown py-1">
                  <div className="max-h-56 overflow-y-auto custom-scrollbar">
                    {filteredSuggestions.length > 0 ? filteredSuggestions.map(u => (
                      <div
                        key={u.id}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setForm({ ...form, id: u.id || 'terdaftar', nama: u.nama, username: u.username || '' });
                          setShowHints(false);
                        }}
                        className="px-4 py-3 cursor-pointer hover:bg-slate-50 border-b border-slate-50 last:border-0 flex flex-col group transition-all"
                      >
                        <span className="font-bold text-slate-800 text-sm group-hover:text-blue-600">{u.nama}</span>
                        {/* Hilangkan @ di username */}
                        <span className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {u.username ? u.username : 'ID Terdaftar'} (Belum ada penempatan)
                        </span>
                      </div>
                    )) : <div className="p-4 text-center text-slate-400 text-xs italic">Data antrean tidak ditemukan.</div>}
                  </div>
                </div>
              )}

              {/* Notifikasi Badge Validasi Cerdas - Hilangkan @ */}
              {form.id && !showHints && (
                <div className="mt-2 text-[10px] font-bold text-emerald-600 flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg w-max animate-fade">
                  <Icon name="check-circle" size={14} className="shrink-0" />
                  <span>{form.username ? `Terhubung dengan Telegram: ${form.username}` : 'Data telah terhubung dengan Bot Telegram'}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="relative z-10">
              <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Nama Petugas</label>
              <div className="p-2.5 bg-slate-100 rounded-lg font-bold text-slate-700 text-sm border border-slate-200 opacity-80">{form.nama}</div>
            </div>
          )}

          {/* Tiga Kolom: Jabatan, Stasiun, dan Status */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <CustomSelect label="Jabatan" value={form.jabatan} options={["Teknisi", "Team Leader", "Partnership"]} onSelect={(v) => setForm({ ...form, jabatan: v })} isOpen={isJabatanOpen} setIsOpen={setIsJabatanOpen} disabled={isSaving} />
            <CustomSelect label="Stasiun" value={form.stasiun} options={stations} onSelect={(v) => setForm({ ...form, stasiun: v })} isOpen={isStationOpen} setIsOpen={setIsStationOpen} disabled={isSaving} />

            {/* Dropdown Status Piket Ditambahkan */}
            <CustomSelect
              label="Status Piket"
              value={String(form.status).toLowerCase().includes('masuk') ? 'On Duty' : 'Libur'}
              options={["On Duty", "Libur"]}
              onSelect={(v) => setForm({ ...form, status: v === 'On Duty' ? 'Masuk' : 'Libur' })}
              isOpen={isStatusOpen}
              setIsOpen={setIsStatusOpen}
              disabled={isSaving}
            />
          </div>
        </div>

        {/* Footer Modal */}
        <div className="p-5 border-t border-slate-100 flex items-center justify-end gap-3 bg-white rounded-b-2xl shrink-0 z-10 relative">
          <button onClick={onClose} disabled={isSaving} className="px-5 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 rounded-lg transition-colors disabled:opacity-50">Batal</button>
          <button
            disabled={!form.nama.trim() || isSaving}
            onClick={handleSaveSubmit}
            className={`px-6 py-2.5 text-sm font-bold text-white rounded-lg shadow-md transition-all active:scale-95 flex items-center gap-2 ${form.nama.trim() && !isSaving ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/30' : 'bg-slate-300 cursor-not-allowed text-slate-50'}`}
          >
            <Icon name={type === 'add' ? "save" : "check"} size={16} />
            {type === 'add' ? 'Simpan Petugas Baru' : 'Simpan Perubahan'}
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}

// --- CARD UNTUK BAGAN ---
function OfficerCardBagan({ person, isLeader = false, isPlaceholder = false }) {
  const isMasuk = !isPlaceholder && String(person.status).toLowerCase().includes('masuk');
  return (
    <div className={`relative flex flex-col items-center p-6 rounded-[2rem] border-2 w-52 transition-all overflow-hidden ${isPlaceholder ? 'bg-white/40 border-dashed border-slate-200 opacity-60' : 'bg-white shadow-sm hover:shadow-2xl border-slate-100'}`}>

      {/* Mengembalikan desain garis lengkung biru asli */}
      {isLeader && !isPlaceholder && <div className="absolute top-0 left-0 w-full h-2 bg-blue-500"></div>}

      <div className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold mb-4 border-4 shadow-inner ${isPlaceholder ? 'bg-slate-50 text-slate-200 border-slate-100' : isMasuk ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-slate-50 text-slate-300 border-slate-100'}`}>
        {person.nama ? person.nama.charAt(0).toUpperCase() : '?'}
      </div>
      <h4 className={`font-bold text-sm truncate w-full text-center leading-none mb-1.5 ${isPlaceholder ? 'text-slate-300' : 'text-slate-800'}`}>{person.nama}</h4>
      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{person.jabatan}</p>

      {!isPlaceholder && (
        <div className={`mt-4 px-3.5 py-1.5 rounded-full text-[9px] font-bold uppercase tracking-wider border flex items-center gap-2 ${isMasuk ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-rose-50 text-rose-500 border-rose-100'}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${isMasuk ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
          {isMasuk ? 'On Duty' : 'Off'}
        </div>
      )}
    </div>
  );
}

// --- KOMPONEN VIEW UTAMA ---
function OfficerManagementView({ teknisiList, onRefresh, onRefreshSilent }) {
  // Untuk dropdown Form (tetap urut abjad agar mudah dicari)
  const allStations = ["Alastua", "Brumbung", "Kalibodri", "Kaliwungu", "Kradenan", "Krengseng", "Randublatung", "Semarang Tawang", "Sulur", "Wadu", "Weleri"].sort();

  // URUTAN SPESIFIK UNTUK GRID 2 KOLOM (Berpasangan Kiri - Kanan)
  const orderedStations = [
    "Alastua", "Brumbung",
    "Kaliwungu", "Kalibodri",
    "Weleri", "Krengseng",
    "Wadu", "Randublatung",
    "Sulur", "Kradenan",
    "Semarang Tawang"
  ];

  const [viewMode, setViewMode] = useState('tabel');
  const [selectedStation, setSelectedStation] = useState(allStations[0]);
  const [modal, setModal] = useState({ isOpen: false, type: '', data: null });

  // STATE LOKAL UNTUK MENCEGAH FULL REFRESH HALAMAN
  const [localTeknisiList, setLocalTeknisiList] = useState(teknisiList || []);
  const [syncToast, setSyncToast] = useState({ show: false, type: '', message: '' });

  // STATE BARU UNTUK MODAL HAPUS PETUGAS
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Sync state lokal jika ada pembaruan data dari props luar
  useEffect(() => {
    setLocalTeknisiList(teknisiList || []);
  }, [teknisiList]);

  // Menggunakan data dari LOKAL state agar UI langsung terupdate
  const assigned = localTeknisiList.filter(t => t.stasiun && t.stasiun !== "");
  const botQueue = localTeknisiList.filter(t => !t.stasiun || t.stasiun === "");
  const totalHadir = assigned.filter(t => String(t.status).toLowerCase().includes('masuk')).length;

  const handleSave = async (finalData) => {
    const isEditing = modal.type === 'edit';
    setModal({ isOpen: false });

    // Simpan data sebelumnya untuk revert jika terjadi error
    const prevTeknisiList = [...localTeknisiList];

    // SUNTIK DATA KE MEMORI LOKAL (Instant UI Update Tanpa Loading Server)
    setLocalTeknisiList(prev => {
      const existsIdx = prev.findIndex(t => t.id === finalData.id || t.username === finalData.username || t.nama === finalData.nama);

      if (existsIdx !== -1) {
        // Jika sudah ada, update datanya di layar
        const updated = [...prev];
        updated[existsIdx] = { ...updated[existsIdx], ...finalData };
        return updated;
      } else {
        // Jika baru, tambahkan ke dalam layar
        return [{ ...finalData, id: finalData.id || 'UID_' + new Date().getTime() }, ...prev];
      }
    });

    setSyncToast({
      show: true,
      type: 'syncing',
      message: isEditing ? 'Menyimpan perubahan petugas...' : 'Menambahkan petugas baru...'
    });

    // Simpan langsung ke Supabase
    try {
      const sbPayload = {
        chat_id: finalData.chatId || null,
        username: finalData.username || null,
        nama: finalData.nama,
        stasiun: finalData.stasiun || '',
        jabatan: finalData.jabatan || 'Teknisi',
        status: finalData.status || 'Active'
      };
      const { data: existList, error: queryErr } = await supabase.from('petugas').select('id').eq('nama', finalData.nama).limit(1);
      if (queryErr) throw queryErr;

      if (existList && existList.length > 0) {
        const { error: updErr } = await supabase.from('petugas').update(sbPayload).eq('id', existList[0].id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase.from('petugas').insert([sbPayload]);
        if (insErr) throw insErr;
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'Manajemen Petugas',
        action: isEditing ? 'UPDATE_PETUGAS' : 'TAMBAH_PETUGAS',
        description: `${isEditing ? 'Memperbarui data petugas' : 'Menambahkan petugas baru'} ${finalData.nama} (${finalData.username || 'Tanpa username'}) - Stasiun: ${finalData.stasiun || '-'}`,
        metadata: finalData
      });

      setSyncToast({
        show: true,
        type: 'success',
        message: isEditing ? 'Perubahan petugas berhasil disimpan!' : 'Petugas baru berhasil ditambahkan!'
      });
      setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3000);

      // Silent refresh untuk update data utama di background
      if (onRefreshSilent) onRefreshSilent();
    } catch (err) {
      console.error("Gagal menyimpan data petugas ke Supabase:", err);
      setSyncToast({
        show: true,
        type: 'error',
        message: (isEditing ? 'Gagal menyimpan perubahan: ' : 'Gagal menambahkan petugas: ') + (err.message || 'Database error')
      });
      setLocalTeknisiList(prevTeknisiList);
    }
  };

  // FUNGSI KONFIRMASI HAPUS
  const confirmDelete = async () => {
    if (deleteTarget) {
      const target = { ...deleteTarget, stasiun: "" };
      const prevTeknisiList = [...localTeknisiList];

      // Hapus/Unassign dari UI sementara
      setLocalTeknisiList(prev => prev.filter(t => t.id !== target.id));
      setDeleteTarget(null);

      setSyncToast({ show: true, type: 'syncing', message: 'Menghapus penempatan petugas...' });

      // Update langsung di Supabase
      try {
        const { error } = await supabase.from('petugas').update({ stasiun: '' }).eq('nama', target.nama);
        if (error) throw error;

        // Audit Trail Log ke activity_logs
        logActivity({
          module: 'Manajemen Petugas',
          action: 'UNASSIGN_PETUGAS',
          description: `Menghapus penempatan stasiun petugas ${target.nama} (Stasiun sebelumnya: ${deleteTarget?.stasiun || '-'})`,
          metadata: { nama: target.nama, stasiunLama: deleteTarget?.stasiun }
        });

        setSyncToast({ show: true, type: 'success', message: 'Penempatan petugas berhasil dihapus!' });
        setTimeout(() => setSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 3000);

        if (onRefreshSilent) onRefreshSilent();
      } catch (err) {
        console.error("Gagal menghapus penempatan petugas di Supabase:", err);
        setSyncToast({ show: true, type: 'error', message: 'Gagal menghapus penempatan petugas: ' + (err.message || 'Error') });
        setLocalTeknisiList(prevTeknisiList);
      }
    }
  };

  return (
    <div className="h-full flex flex-col font-sans page-enter relative">

      {/* TOAST POP-UP STATUS SINKRONISASI LENGKAP & PREMIUM */}
      {syncToast.show && ReactDOM.createPortal(
        <div className={`fixed top-6 left-1/2 transform -translate-x-1/2 z-[9999] bg-white border rounded-full shadow-2xl px-5 py-3 flex items-center gap-3 animate-dropdown transition-all ${syncToast.type === 'syncing' ? 'border-blue-200' :
          syncToast.type === 'success' ? 'border-emerald-200' : 'border-rose-200'
          }`}>
          <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${syncToast.type === 'syncing' ? 'bg-blue-500' :
            syncToast.type === 'success' ? 'bg-emerald-500' : 'bg-rose-500'
            }`}>
            <Icon name={
              syncToast.type === 'syncing' ? "refresh-cw" :
                syncToast.type === 'success' ? "check" : "alert-circle"
            } className={`text-white ${syncToast.type === 'syncing' ? 'animate-spin' : ''}`} size={14} />
          </div>
          <span className="text-sm font-bold text-slate-700">{syncToast.message}</span>
        </div>,
        document.body
      )}

      {/* POPUP KONFIRMASI HAPUS CUSTOM */}
      {deleteTarget && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 animate-fade" onClick={() => setDeleteTarget(null)}></div>
          <div className="bg-white rounded-3xl shadow-2xl p-0 relative z-10 max-w-sm w-full animate-modal overflow-hidden border border-slate-100 text-center">

            <div className="bg-rose-600 p-6 text-center relative overflow-hidden">
              <div className="absolute top-0 right-0 opacity-10 transform translate-x-4 -translate-y-4">
                <Icon name="trash-2" size={100} className="text-white" />
              </div>
              <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-3 relative z-10 border border-white/30">
                <Icon name="trash-2" size={28} className="text-white" />
              </div>
              <h3 className="text-xl font-bold text-white relative z-10 tracking-wide">Hapus Petugas</h3>
            </div>

            <div className="p-7">
              <p className="text-sm text-slate-600 mb-6 font-medium leading-relaxed">
                Hapus <b className="text-slate-800">{deleteTarget.nama}</b> dari daftar petugas di stasiun ini?
              </p>
              <div className="flex gap-3">
                <button onClick={() => setDeleteTarget(null)} className="flex-1 py-3 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors">Batal</button>
                <button onClick={confirmDelete} className="flex-1 py-3 rounded-xl font-bold text-white bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-500/30 transition-all active:scale-95">Ya, Hapus</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* HEADER UI */}
      <div className="mb-4 sm:mb-8 flex flex-col md:flex-row items-center justify-between gap-3 sm:gap-4 shrink-0">
        <div className="flex items-center gap-3 sm:gap-4 w-full md:w-auto">
          <div className="p-2.5 sm:p-3.5 bg-blue-600 text-white rounded-xl sm:rounded-2xl shadow-lg shadow-blue-500/20 shrink-0">
            <Icon name="users" size={20} className="sm:w-[26px] sm:h-[26px]" />
          </div>
          <div className="flex flex-col justify-center">
            <h2 className="text-lg sm:text-[22px] font-bold text-slate-800 tracking-tight mb-0.5">Data Petugas Lapangan</h2>
            <p className="text-[11px] sm:text-[13px] font-medium text-slate-500">Status Piket dan Penempatan Petugas.</p>
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-4 flex-col sm:flex-row w-full md:w-auto">
          <div className="flex items-center gap-2 sm:gap-3 bg-white p-1.5 sm:p-2 rounded-xl shadow-sm border border-slate-200 w-full sm:w-auto shrink-0 justify-center">
            <div className="flex flex-col items-center px-3 sm:px-4 border-r border-slate-100">
              <span className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Total</span>
              <span className="text-base sm:text-xl font-bold text-slate-700 leading-none">{assigned.length}</span>
            </div>
            <div className="flex flex-col items-center px-3 sm:px-4 border-r border-slate-100">
              <span className="text-[9px] sm:text-[10px] font-bold text-emerald-500 uppercase tracking-wider mb-0.5">On Duty</span>
              <span className="text-base sm:text-xl font-bold text-emerald-600 leading-none">{totalHadir}</span>
            </div>
            <div className="flex flex-col items-center px-3 sm:px-4">
              <span className="text-[9px] sm:text-[10px] font-bold text-rose-500 uppercase tracking-wider mb-0.5">Libur</span>
              <span className="text-base sm:text-xl font-bold text-rose-600 leading-none">{assigned.length - totalHadir}</span>
            </div>
          </div>
          <div className="flex bg-slate-200/60 p-1 rounded-xl shrink-0 border border-slate-300/30 w-full sm:w-auto justify-center">
            <button onClick={() => setViewMode('tabel')} className={`flex-1 sm:flex-none px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${viewMode === 'tabel' ? 'bg-white text-blue-600 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}><Icon name="list" size={14} /> Tabel</button>
            <button onClick={() => setViewMode('bagan')} className={`flex-1 sm:flex-none px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${viewMode === 'bagan' ? 'bg-white text-blue-600 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}><Icon name="network" size={14} /> Struktur</button>
          </div>
        </div>
      </div>

      <div className="flex justify-end mb-4 sm:mb-6 relative z-20 shrink-0">
        <button onClick={() => setModal({ isOpen: true, type: 'add' })} className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold py-2.5 sm:py-3 px-6 rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 active:scale-95">
          <Icon name="plus" size={16} className="sm:w-[18px] sm:h-[18px]" /> Tambah Petugas
        </button>
      </div>

      {viewMode === 'tabel' && (
        <div className="flex-1 overflow-y-auto pb-20 custom-scrollbar pr-1 sm:pr-2">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
            {orderedStations.map(st => {
              const members = assigned.filter(t => t.stasiun === st && t.nama).sort((a, b) => (a.jabatan || '').includes('Leader') ? -1 : 1);

              return (
                <div key={st} className="bg-white rounded-xl sm:rounded-3xl shadow-sm border border-slate-200 overflow-hidden w-full flex flex-col">

                  <div className="bg-slate-50 px-3 py-2.5 sm:px-5 sm:py-4 border-b border-slate-200 flex justify-between items-center">
                    <h3 className="font-bold text-slate-700 flex items-center gap-2 text-xs sm:text-[15px]">
                      <Icon name="map-pin" size={14} className="text-blue-500 sm:w-[18px] sm:h-[18px]" />Stasiun {st}
                    </h3>
                    <span className="text-[10px] sm:text-xs font-bold text-slate-500 bg-white px-2 py-0.5 sm:px-3 sm:py-1 rounded-md sm:rounded-lg border border-slate-200 shadow-sm">
                      On Duty: <span className="text-emerald-600">{members.filter(m => String(m.status).toLowerCase().includes('masuk')).length}</span> / {members.length}
                    </span>
                  </div>

                  <div className="w-full overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-500 font-bold text-[9px] sm:text-xs uppercase tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="hidden sm:table-cell px-4 py-3.5 w-10 text-center">No</th>
                          <th className="px-1.5 py-2 sm:px-4 sm:py-3.5 w-full">Nama Petugas</th>
                          <th className="hidden sm:table-cell px-4 py-3.5 w-24 text-center">Jabatan</th>
                          <th className="px-1.5 py-2 sm:px-4 sm:py-3.5 w-[65px] sm:w-28 text-center">Status</th>
                          <th className="px-1.5 py-2 sm:px-4 sm:py-3.5 w-10 sm:w-16 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((p, idx) => (
                          <tr key={`${p.id || 'p'}-${idx}`} className="hover:bg-slate-50/70 transition-colors group">
                            <td className="hidden sm:table-cell px-4 py-3 text-center font-mono text-slate-400 font-semibold text-sm border-b border-slate-100">{idx + 1}</td>

                            <td className="px-1.5 py-2 sm:px-4 sm:py-3 border-b border-slate-100 w-full max-w-[140px] sm:max-w-none">
                              <div className="flex items-center gap-1.5 sm:gap-3">
                                <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-bold text-[9px] sm:text-xs shrink-0 ${String(p.status).toLowerCase().includes('masuk') ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400'}`}>
                                  {p.nama ? p.nama.charAt(0).toUpperCase() : '?'}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold text-slate-800 text-[10px] sm:text-sm truncate leading-tight" title={p.nama}>{p.nama}</div>
                                  <div className="text-[8px] sm:text-xs text-slate-500 font-mono truncate mt-0.5 flex items-center gap-1" title={p.username || ''}>
                                    <span>{p.username || '-'}</span>
                                    {/* JABATAN MUNCUL DI BAWAH NAMA PADA MOBILE */}
                                    <span className={`sm:hidden text-[7px] font-bold px-1 py-0.5 rounded border whitespace-nowrap ${p.jabatan?.includes('Leader') ? 'bg-indigo-50 text-indigo-600 border-indigo-100' :
                                      p.jabatan?.includes('Partnership') ? 'bg-amber-50 text-amber-600 border-amber-100' :
                                        'bg-slate-50 text-slate-500'
                                      }`}>
                                      {p.jabatan?.replace('Team ', '')}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="hidden sm:table-cell px-4 py-3 border-b border-slate-100 text-center w-24">
                              <span className={`text-[11px] font-bold px-2 py-1 rounded border whitespace-nowrap ${p.jabatan?.includes('Leader') ? 'bg-indigo-50 text-indigo-600 border-indigo-100' :
                                p.jabatan?.includes('Partnership') ? 'bg-amber-50 text-amber-600 border-amber-100' :
                                  'bg-slate-50 text-slate-500'
                                }`}>
                                {p.jabatan?.replace('Team ', '')}
                              </span>
                            </td>

                            <td className="px-1.5 py-2 sm:px-4 sm:py-3 text-center border-b border-slate-100 w-[65px] sm:w-28">
                              <span className={`inline-flex items-center gap-1 sm:gap-1.5 px-1.5 py-0.5 sm:px-3 sm:py-1 rounded-full text-[8px] sm:text-[10px] font-bold uppercase tracking-wider border whitespace-nowrap ${String(p.status).toLowerCase().includes('masuk') ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-rose-50 text-rose-500 border-rose-100'}`}>
                                <span className={`w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full shrink-0 ${String(p.status).toLowerCase().includes('masuk') ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
                                {String(p.status).toLowerCase().includes('masuk') ? 'On Duty' : 'Libur'}
                              </span>
                            </td>

                            <td className="px-1.5 py-2 sm:px-4 sm:py-3 text-center border-b border-slate-100 w-10 sm:w-16">
                              <div className="flex flex-col sm:flex-row justify-center gap-1 sm:gap-2 opacity-100 sm:opacity-40 sm:group-hover:opacity-100 transition-opacity">
                                <button onClick={() => setModal({ isOpen: true, type: 'edit', data: p })} className="p-1 sm:p-1.5 bg-blue-50 text-blue-600 rounded flex-1 sm:flex-none sm:rounded-lg hover:bg-blue-100 transition-all flex justify-center"><Icon name="edit" size={12} className="sm:w-[14px] sm:h-[14px]" /></button>
                                <button onClick={() => setDeleteTarget(p)} className="p-1 sm:p-1.5 bg-rose-50 text-rose-600 rounded flex-1 sm:flex-none sm:rounded-lg hover:bg-rose-100 transition-all flex justify-center"><Icon name="trash-2" size={12} className="sm:w-[14px] sm:h-[14px]" /></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                        {members.length === 0 && (
                          <tr>
                            <td colSpan="5" className="text-center py-4 sm:py-8 text-slate-400 italic text-[10px] sm:text-xs border-b border-slate-100">
                              Belum ada tim terdaftar di stasiun ini.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* TAMPILAN STRUKTUR BAGAN */}
      {viewMode === 'bagan' && (
        <div className="flex-1 flex flex-col overflow-hidden page-enter">

          <div className="flex gap-2.5 overflow-x-auto pb-4 pt-2 px-2 -ml-2 shrink-0 no-scrollbar">
            {orderedStations.map(st => <button key={st} onClick={() => setSelectedStation(st)} className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${selectedStation === st ? 'bg-slate-800 text-white shadow-md transform scale-105' : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-50'}`}>{st}</button>)}
          </div>

          <div className="flex-1 bg-white rounded-3xl border border-slate-200 p-10 overflow-auto flex justify-center items-start shadow-inner relative">
            <div className="org-tree w-max min-w-full pb-10">
              <ul><li>
                <div className="flex justify-center gap-8">
                  {(() => {
                    const leaders = assigned.filter(t => t.stasiun === selectedStation && t.jabatan.includes('Leader'));
                    if (leaders.length > 0) return leaders.map((tl, i) => <OfficerCardBagan key={`${tl.id || 'ldr'}-${i}`} person={tl} isLeader={true} />);
                    return <OfficerCardBagan isPlaceholder={true} person={{ nama: 'TL Belum Ada', jabatan: 'Team Leader' }} isLeader={true} />;
                  })()}
                </div>
                <ul>
                  {(() => {
                    const techs = assigned.filter(t => t.stasiun === selectedStation && !t.jabatan.includes('Leader'));
                    const nodes = techs.map((tech, i) => <li key={`${tech.id || 'tch'}-${i}`}><OfficerCardBagan person={tech} /></li>);
                    while (nodes.length < 2) nodes.push(<li key={`p-${nodes.length}`}><OfficerCardBagan isPlaceholder={true} person={{ nama: 'Petugas Kosong', jabatan: 'Teknisi' }} /></li>);
                    return nodes;
                  })()}
                </ul>
              </li></ul>
            </div>
          </div>
        </div>
      )}

      {/* PEMANGGILAN MODAL */}
      {modal.isOpen && (
        <OfficerFormModal type={modal.type} data={modal.data} unassignedList={botQueue} stations={allStations} onClose={() => setModal({ isOpen: false })} onSave={handleSave} />
      )}
    </div>
  );
}


export default OfficerManagementView;
