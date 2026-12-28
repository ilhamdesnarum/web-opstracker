import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import MobileBottomSheet from './MobileBottomSheet';
import Icon from './Icon';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import { fetchStarliteIkrList } from '../services/partnerVisitService';

const STASIUN_OPTIONS = [
  'Alastua',
  'Brumbung',
  'Kalibodri',
  'Kaliwungu',
  'Kradenan',
  'Krengseng',
  'Randublatung',
  'Semarang Tawang',
  'Sulur',
  'Wadu',
  'Weleri'
];

const SEKTOR_OPTIONS = [
  'Barat',
  'Tengah',
  'Timur'
];

const STASIUN_SEKTOR_MAP = {
  Alastua: 'Tengah',
  Brumbung: 'Tengah',
  Demak: 'Tengah',
  'Semarang Tawang': 'Tengah',
  Kalibodri: 'Barat',
  Kaliwungu: 'Barat',
  Krengseng: 'Barat',
  Weleri: 'Barat',
  Kradenan: 'Timur',
  Randublatung: 'Timur',
  Sulur: 'Timur',
  Wadu: 'Timur'
};

const ROLE_OPTIONS = [
  'Teknisi Provisioning',
  'Teknisi Assurance',
  'Team Leader',
  'SPV Site',
  'Helpdesk',
  'Admin'
];

const parseAreaKerjaList = (raw) =>
  String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const isMultiStasiunRole = (role) => {
  const r = String(role || '').trim().toLowerCase();
  return r.includes('leader') || r === 'tl' || r.includes('spv') || r.includes('supervisor');
};

function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Pilih opsi...',
  variant = 'form',
  align = 'left',
  menuMinWidth = ''
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const selectedOpt = options.find((o) => String(o.value) === String(value));
  const isFilter = variant === 'filter';

  return (
    <div className={`relative ${open ? 'z-[80]' : 'z-10'}`}>
      {open && (
        <div
          className="fixed inset-0 z-[70]"
          onClick={() => setOpen(false)}
        />
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 text-left text-xs font-semibold transition-all cursor-pointer outline-none ${
          isFilter
            ? `px-3 py-2 rounded-xl border ${
                open
                  ? 'bg-white border-blue-500 ring-2 ring-blue-500/20 text-slate-900'
                  : 'bg-slate-50 border-slate-200 hover:bg-white hover:border-slate-300 text-slate-700'
              }`
            : `px-3 py-2 rounded-lg border ${
                open
                  ? 'bg-white border-blue-500 ring-2 ring-blue-500/20 text-slate-900'
                  : 'bg-white border-slate-300 hover:border-slate-400 text-slate-800'
              }`
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {selectedOpt?.dotClass && (
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selectedOpt.dotClass}`} />
          )}
          <span className="truncate">{selectedOpt ? selectedOpt.label : (value || placeholder)}</span>
        </span>
        <Icon
          name={open ? 'chevron-up' : 'chevron-down'}
          size={14}
          className={`shrink-0 transition-colors ${open ? 'text-blue-600' : 'text-slate-400'}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute top-full mt-1 bg-white border border-slate-200/90 shadow-xl rounded-xl p-1.5 z-[85] max-h-60 overflow-y-auto overscroll-contain custom-scrollbar space-y-0.5 ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${menuMinWidth || 'min-w-full'}`}
        >
          {options.map((opt) => {
            const isSelected = String(opt.value) === String(value);
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors border text-left ${
                  isSelected
                    ? 'bg-blue-50/90 border-blue-200 text-blue-800 font-bold'
                    : 'border-transparent hover:bg-slate-50 text-slate-700 font-medium'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  {opt.dotClass && (
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${opt.dotClass}`} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {opt.badge && (
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold leading-none">
                      {opt.badge}
                    </span>
                  )}
                  {isSelected && <Icon name="check" size={13} className="text-blue-600 shrink-0" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MultiSelectStasiun({ selectedList = [], onChange, currentSektor = '' }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggleStation = (st) => {
    const exists = selectedList.includes(st);
    const next = exists
      ? selectedList.filter((item) => item !== st)
      : [...selectedList, st];
    onChange(next);
  };

  const sectorStations = SEKTOR_OPTIONS.includes(currentSektor)
    ? STASIUN_OPTIONS.filter((st) => STASIUN_SEKTOR_MAP[st] === currentSektor)
    : [];

  return (
    <div className={`relative ${open ? 'z-[80]' : 'z-10'}`}>
      {open && (
        <div
          className="fixed inset-0 z-[70]"
          onClick={() => setOpen(false)}
        />
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={selectedList.join(', ') || 'Pilih satu atau lebih stasiun'}
        className={`w-full min-h-[34px] px-2.5 py-1.5 rounded-lg border text-left text-xs transition-all cursor-pointer outline-none flex items-center justify-between gap-2 ${
          open
            ? 'bg-white border-blue-500 ring-2 ring-blue-500/20'
            : 'bg-white border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex items-center gap-1 flex-wrap min-w-0 flex-1">
          {selectedList.length === 0 ? (
            <span className="text-slate-400 font-medium px-0.5">Pilih stasiun...</span>
          ) : selectedList.length <= 2 ? (
            selectedList.map((st) => (
              <span
                key={st}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200/80 text-[11px] font-semibold leading-none"
              >
                <span>{st}</span>
              </span>
            ))
          ) : (
            <>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200/80 text-[11px] font-semibold leading-none">
                {selectedList[0]}
              </span>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10.5px] font-bold leading-none tabular-nums">
                +{selectedList.length - 1} stasiun
              </span>
            </>
          )}
        </div>
        <Icon
          name={open ? 'chevron-up' : 'chevron-down'}
          size={14}
          className={`shrink-0 transition-colors ${open ? 'text-blue-600' : 'text-slate-400'}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200/90 shadow-xl rounded-xl overflow-hidden z-[85] min-w-[240px]">
          <div className="px-2.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] font-bold text-slate-500 tabular-nums">
              {selectedList.length} dipilih
            </span>
            <div className="flex items-center gap-1.5">
              {sectorStations.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange(sectorStations)}
                  className="text-[10.5px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                >
                  Semua {currentSektor}
                </button>
              )}
              {selectedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[10.5px] font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="p-1.5 max-h-52 overflow-y-auto overscroll-contain custom-scrollbar space-y-0.5">
            {STASIUN_OPTIONS.map((st) => {
              const checked = selectedList.includes(st);
              const sek = STASIUN_SEKTOR_MAP[st] || '';
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => toggleStation(st)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors border text-left ${
                    checked
                      ? 'bg-blue-50/90 border-blue-200 text-blue-900 font-bold'
                      : 'border-transparent hover:bg-slate-50 text-slate-700 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border transition-colors shrink-0 ${
                        checked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {checked && <Icon name="check" size={11} />}
                    </span>
                    <span className="truncate">{st}</span>
                  </span>
                  {sek && (
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold leading-none shrink-0">
                      {sek}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="px-2.5 py-1.5 bg-slate-50 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
            >
              Selesai
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ManagePetugasModal({
  isOpen = false,
  onClose,
  onPetugasUpdated,
  onPendingCountChange
}) {
  const [petugasList, setPetugasList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [stasiunFilter, setStasiunFilter] = useState('ALL');
  const [sektorFilter, setSektorFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Form State
  const [showForm, setShowForm] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isProcessingPending, setIsProcessingPending] = useState(false);
  const [formData, setFormData] = useState({
    nik: '',
    full_name: '',
    nick_name: '',
    role: 'Teknisi Provisioning',
    area_kerja: 'Kaliwungu',
    sektor: 'Barat',
    kontak_hp: '',
    email: '',
    akun_ikr: '',
    partner_ikr_id: '',
    password: 'dja123!',
    status: 'Aktif'
  });

  // Starlite IKR API Sync State
  const [starliteIkrs, setStarliteIkrs] = useState([]);
  const [isSyncingStarliteIkr, setIsSyncingStarliteIkr] = useState(false);
  const [isIkrDropdownOpen, setIsIkrDropdownOpen] = useState(false);
  const [ikrDropdownSearch, setIkrDropdownSearch] = useState('');

  const filteredStarliteIkrs = useMemo(() => {
    const q = ikrDropdownSearch.trim().toLowerCase();
    if (!q) return starliteIkrs;
    return starliteIkrs.filter((ik) =>
      String(ik.name || '').toLowerCase().includes(q) ||
      String(ik.stationName || '').toLowerCase().includes(q) ||
      String(ik.email || '').toLowerCase().includes(q)
    );
  }, [starliteIkrs, ikrDropdownSearch]);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // 1. Fetch Petugas dari tabel list_petugas di Supabase
  const fetchPetugas = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('list_petugas')
        .select('*')
        .order('full_name', { ascending: true });

      if (error) {
        console.warn('Gagal fetch list_petugas:', error);
        showToast('Gagal memuat data petugas: ' + error.message, 'error');
      } else {
        const rows = data || [];
        setPetugasList(rows);
        if (typeof onPendingCountChange === 'function') {
          const pCount = rows.filter(r => String(r.status || '').trim().toLowerCase() === 'pending').length;
          onPendingCountChange(pCount);
        }
      }
    } catch (err) {
      console.error('Fetch list_petugas error:', err);
      showToast('Error koneksi database: ' + err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchPetugas();
      fetchStarliteIkrList('active')
        .then((list) => {
          const sorted = [...(list || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
          setStarliteIkrs(sorted);
        })
        .catch((err) => console.warn('Fetch Starlite IKR list warning:', err));
    }
  }, [isOpen]);

  const handleSyncStarliteIkrs = async () => {
    if (isSyncingStarliteIkr) return;
    setIsSyncingStarliteIkr(true);
    try {
      const liveIkrs = await fetchStarliteIkrList('active');
      const sorted = [...(liveIkrs || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      setStarliteIkrs(sorted);

      if (sorted.length === 0) {
        showToast('Daftar akun IKR aktif dari Starlite kosong.', 'error');
        return;
      }

      const byName = new Map();
      const byEmail = new Map();
      sorted.forEach((ik) => {
        if (ik.name) byName.set(ik.name.toLowerCase(), ik);
        if (ik.email) byEmail.set(ik.email.toLowerCase(), ik);
      });

      let updatedCount = 0;
      let alreadySynced = 0;

      for (const p of petugasList) {
        const curAkun = String(p.akun_ikr || '').trim().toLowerCase();
        const curEmail = String(p.email || '').trim().toLowerCase();
        const curName = String(p.full_name || '').trim().toLowerCase();

        const matched =
          (curAkun && byName.get(curAkun)) ||
          (curEmail && byEmail.get(curEmail)) ||
          (curName && byName.get(curName)) ||
          null;

        if (!matched) continue;

        const nextAkun = matched.name;
        const nextId = String(matched.id);
        if (String(p.partner_ikr_id || '') === nextId && String(p.akun_ikr || '') === nextAkun) {
          alreadySynced++;
          continue;
        }

        const { error: updErr } = await supabase
          .from('list_petugas')
          .update({
            akun_ikr: nextAkun,
            partner_ikr_id: nextId,
            updated_at: new Date().toISOString()
          })
          .eq('id', p.id);

        if (!updErr) updatedCount++;
      }

      if (updatedCount > 0) {
        logActivity({
          module: 'Manajemen Petugas',
          action: 'SYNC_STARLITE_IKR',
          description: `Sinkronisasi akun IKR Starlite ke list_petugas: ${updatedCount} diperbarui, ${alreadySynced} sudah sinkron`,
          metadata: { totalStarliteActive: sorted.length, updatedCount, alreadySynced }
        });
        await fetchPetugas();
        if (typeof onPetugasUpdated === 'function') onPetugasUpdated();
      }

      showToast(
        updatedCount > 0
          ? `Sinkronisasi IKR selesai: ${updatedCount} petugas diperbarui (${alreadySynced} sudah sinkron).`
          : `Semua petugas yang cocok sudah sinkron (${alreadySynced} terhubung dari ${sorted.length} IKR aktif Starlite).`,
        'success'
      );
    } catch (err) {
      showToast('Gagal sinkron IKR Starlite: ' + (err?.message || err), 'error');
    } finally {
      setIsSyncingStarliteIkr(false);
    }
  };

  const handleOpenAdd = () => {
    setFormData({
      nik: '',
      full_name: '',
      nick_name: '',
      role: 'Teknisi Provisioning',
      area_kerja: 'Kaliwungu',
      sektor: 'Barat',
      kontak_hp: '',
      email: '',
      akun_ikr: '',
      partner_ikr_id: '',
      password: 'dja123!',
      status: 'Aktif'
    });
    setEditingId(null);
    setIsProcessingPending(false);
    setShowPassword(false);
    setShowForm(true);
  };

  const handleEdit = (p) => {
    setFormData({
      nik: p.nik || '',
      full_name: p.full_name || '',
      nick_name: p.nick_name || '',
      role: p.role || 'Teknisi Provisioning',
      area_kerja: p.area_kerja || 'Kaliwungu',
      sektor: p.sektor || 'Barat',
      kontak_hp: p.kontak_hp || '',
      email: p.email || '',
      akun_ikr: p.akun_ikr || '',
      partner_ikr_id: p.partner_ikr_id || '',
      password: p.password || 'dja123!',
      status: p.status || 'Aktif'
    });
    setEditingId(p.id);
    setIsProcessingPending(false);
    setShowPassword(false);
    setShowForm(true);
  };

  const handleProcessPending = (p) => {
    const defaultArea = p.area_kerja || 'Kaliwungu';
    const isAdminRole = String(p.role || '').trim().toLowerCase() === 'admin';
    const resolvedArea = isAdminRole ? (p.area_kerja || 'Semua Area') : defaultArea;
    const resolvedSektor = isAdminRole
      ? (p.sektor || 'Semua Area')
      : (p.sektor || STASIUN_SEKTOR_MAP[resolvedArea] || 'Barat');

    setFormData({
      nik: p.nik || '',
      full_name: p.full_name || '',
      nick_name: p.nick_name || '',
      role: p.role || 'Teknisi Provisioning',
      area_kerja: resolvedArea,
      sektor: resolvedSektor,
      kontak_hp: p.kontak_hp || '',
      email: p.email || '',
      akun_ikr: p.akun_ikr || '',
      partner_ikr_id: p.partner_ikr_id || '',
      password: p.password || 'dja123!',
      status: 'Aktif'
    });
    setEditingId(p.id);
    setIsProcessingPending(true);
    setShowPassword(false);
    setShowForm(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.full_name.trim()) {
      showToast('Nama lengkap petugas wajib diisi!', 'error');
      return;
    }
    if (!formData.nick_name.trim()) {
      showToast('Nama panggilan petugas wajib diisi!', 'error');
      return;
    }
    if (!String(formData.area_kerja || '').trim()) {
      showToast('Minimal 1 stasiun (area kerja) wajib dipilih!', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        nik: formData.nik ? formData.nik.trim() : null,
        full_name: formData.full_name.trim(),
        nick_name: formData.nick_name.trim(),
        role: formData.role || 'Teknisi Provisioning',
        area_kerja: formData.area_kerja || 'Kaliwungu',
        sektor: formData.sektor || 'Barat',
        kontak_hp: formData.kontak_hp ? formData.kontak_hp.trim() : null,
        email: formData.email ? formData.email.trim() : null,
        akun_ikr: formData.akun_ikr ? formData.akun_ikr.trim() : null,
        partner_ikr_id: formData.partner_ikr_id ? String(formData.partner_ikr_id).trim() : null,
        password: formData.password ? formData.password.trim() : 'dja123!',
        status: isProcessingPending ? 'Aktif' : (formData.status || 'Aktif'),
        updated_at: new Date().toISOString()
      };

      const { password: _omitPwd, ...safeLogMeta } = payload;

      if (editingId) {
        const { error } = await supabase
          .from('list_petugas')
          .update(payload)
          .eq('id', editingId);

        if (error) throw error;
        showToast(
          isProcessingPending
            ? `Registrasi ${payload.full_name} disetujui dan akun sekarang Aktif!`
            : `Data petugas ${payload.full_name} berhasil diperbarui!`,
          'success'
        );

        logActivity({
          module: 'Manajemen Petugas',
          action: isProcessingPending ? 'APPROVE_PETUGAS' : 'UPDATE_PETUGAS',
          description: isProcessingPending
            ? `Memproses & menyetujui registrasi petugas baru ${payload.full_name} (${payload.nick_name}) menjadi Aktif`
            : `Memperbarui master data petugas ${payload.full_name} (${payload.nick_name})`,
          metadata: safeLogMeta
        });
      } else {
        const { error } = await supabase
          .from('list_petugas')
          .insert([payload]);

        if (error) throw error;
        showToast(`Petugas baru ${payload.full_name} berhasil ditambahkan!`, 'success');

        logActivity({
          module: 'Manajemen Petugas',
          action: 'TAMBAH_PETUGAS',
          description: `Menambahkan master data petugas baru ${payload.full_name} (${payload.nick_name}) - Peran: ${payload.role}`,
          metadata: safeLogMeta
        });
      }

      setShowForm(false);
      setEditingId(null);
      setIsProcessingPending(false);
      fetchPetugas();
      if (typeof onPetugasUpdated === 'function') onPetugasUpdated();
    } catch (err) {
      console.error('Save list_petugas error:', err);
      showToast('Gagal menyimpan: ' + err.message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (p) => {
    const currentStatus = String(p.status || 'Aktif').trim().toLowerCase();
    if (currentStatus === 'pending') {
      handleProcessPending(p);
      return;
    }
    const newStatus = currentStatus === 'aktif' ? 'Non-Aktif' : 'Aktif';
    try {
      const { error } = await supabase
        .from('list_petugas')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', p.id);

      if (error) throw error;
      setPetugasList(prev => prev.map(item => item.id === p.id ? { ...item, status: newStatus } : item));
      showToast(`Status ${p.full_name} diubah menjadi ${newStatus}!`, 'success');

      logActivity({
        module: 'Manajemen Petugas',
        action: 'STATUS_PETUGAS',
        description: `Mengubah status petugas ${p.full_name} (${p.nick_name || '-'}) menjadi ${newStatus}`,
        metadata: { id: p.id, full_name: p.full_name, status: newStatus }
      });

      if (typeof onPetugasUpdated === 'function') onPetugasUpdated();
    } catch (err) {
      console.error('Toggle status error:', err);
      showToast('Gagal mengubah status: ' + err.message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const { error } = await supabase
        .from('list_petugas')
        .delete()
        .eq('id', deleteTarget.id);

      if (error) throw error;
      setPetugasList(prev => {
        const next = prev.filter(item => item.id !== deleteTarget.id);
        if (typeof onPendingCountChange === 'function') {
          onPendingCountChange(next.filter(r => String(r.status || '').trim().toLowerCase() === 'pending').length);
        }
        return next;
      });
      showToast(`Petugas ${deleteTarget.full_name} berhasil dihapus!`, 'success');

      logActivity({
        module: 'Manajemen Petugas',
        action: 'HAPUS_PETUGAS',
        description: `Menghapus master data petugas ${deleteTarget.full_name} (${deleteTarget.nick_name})`,
        metadata: deleteTarget
      });

      if (typeof onPetugasUpdated === 'function') onPetugasUpdated();
    } catch (err) {
      console.error('Delete list_petugas error:', err);
      showToast('Gagal menghapus: ' + err.message, 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  // Filtered & Sorted List (Pending selalu tampil paling atas agar langsung terlihat)
  const filteredList = useMemo(() => {
    return petugasList
      .filter(p => {
        const q = searchQuery.toLowerCase().trim();
        const matchSearch = !q ||
          (p.nik && String(p.nik).toLowerCase().includes(q)) ||
          (p.full_name && p.full_name.toLowerCase().includes(q)) ||
          (p.nick_name && p.nick_name.toLowerCase().includes(q)) ||
          (p.area_kerja && p.area_kerja.toLowerCase().includes(q)) ||
          (p.sektor && p.sektor.toLowerCase().includes(q)) ||
          (p.role && p.role.toLowerCase().includes(q)) ||
          (p.kontak_hp && p.kontak_hp.includes(q)) ||
          (p.email && p.email.toLowerCase().includes(q)) ||
          (p.akun_ikr && p.akun_ikr.toLowerCase().includes(q));

        const matchStasiun =
          stasiunFilter === 'ALL' ||
          parseAreaKerjaList(p.area_kerja).some(
            (st) => st.toLowerCase() === stasiunFilter.toLowerCase()
          );
        const matchSektor = sektorFilter === 'ALL' || (p.sektor || '').toLowerCase() === sektorFilter.toLowerCase();
        const matchRole = roleFilter === 'ALL' || (p.role || '').toLowerCase() === roleFilter.toLowerCase();
        const matchStatus = statusFilter === 'ALL' || String(p.status || 'Aktif').trim().toLowerCase() === statusFilter.toLowerCase();

        return matchSearch && matchStasiun && matchSektor && matchRole && matchStatus;
      })
      .sort((a, b) => {
        const aPending = String(a.status || '').trim().toLowerCase() === 'pending' ? 0 : 1;
        const bPending = String(b.status || '').trim().toLowerCase() === 'pending' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        if (aPending === 0 && bPending === 0) {
          return String(b.created_at || '').localeCompare(String(a.created_at || ''));
        }
        return String(a.full_name || '').localeCompare(String(b.full_name || ''));
      });
  }, [petugasList, searchQuery, stasiunFilter, sektorFilter, roleFilter, statusFilter]);

  // KPIs
  const totalCount = petugasList.length;
  const activeCount = petugasList.filter(p => String(p.status || 'Aktif').trim().toLowerCase() === 'aktif').length;
  const pendingCount = petugasList.filter(p => String(p.status || '').trim().toLowerCase() === 'pending').length;
  const provCount = petugasList.filter(p => (p.role || '').toLowerCase().includes('provisioning')).length;
  const assuranceCount = petugasList.filter(p => {
    const r = (p.role || '').toLowerCase();
    return r.includes('assurance') || r.includes('sat');
  }).length;
  const spvCount = petugasList.filter(p => (p.role || '').toLowerCase().includes('spv') || (p.role || '').toLowerCase().includes('supervisor')).length;
  const tlOnlyCount = petugasList.filter(p => (p.role || '').toLowerCase().includes('leader') || (p.role || '').toLowerCase() === 'tl').length;
  const leaderCount = spvCount + tlOnlyCount;
  const uniqueStasiunCount = new Set(
    petugasList
      .flatMap(p => parseAreaKerjaList(p.area_kerja))
      .filter(s => s && s !== 'Semua Area')
  ).size;
  const hasActiveFilter = Boolean(searchQuery.trim() || stasiunFilter !== 'ALL' || sektorFilter !== 'ALL' || roleFilter !== 'ALL' || statusFilter !== 'ALL');

  const roleFilterOptions = useMemo(() => {
    const hasLegacyFtth = petugasList.some(p => (p.role || '').toLowerCase() === 'teknisi ftth');
    return hasLegacyFtth ? [...ROLE_OPTIONS, 'Teknisi FTTH'] : ROLE_OPTIONS;
  }, [petugasList]);

  const getRoleBadge = (role) => {
    const r = (role || '').toLowerCase();
    if (r.includes('leader') || r === 'tl') {
      return { label: role, bg: 'bg-blue-50 text-blue-700 border-blue-200' };
    }
    if (r.includes('spv') || r.includes('supervisor')) {
      return { label: role, bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    }
    if (r.includes('assurance') || r.includes('sat')) {
      return { label: role, bg: 'bg-amber-50 text-amber-700 border-amber-200' };
    }
    if (r.includes('admin')) {
      return { label: role, bg: 'bg-violet-50 text-violet-700 border-violet-200' };
    }
    if (r.includes('provisioning') || r.includes('teknisi')) {
      return { label: role, bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    }
    return { label: role || 'Teknisi Provisioning', bg: 'bg-slate-50 text-slate-700 border-slate-200' };
  };

  const getSektorBadge = (sektor) => {
    switch (sektor) {
      case 'Semua Area':
        return 'bg-violet-50 text-violet-700 border-violet-200';
      case 'Barat':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Tengah':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Timur':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const formatWaLink = (raw) => {
    if (!raw) return null;
    let digits = String(raw).replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    else if (!digits.startsWith('62') && digits.length >= 8) digits = '62' + digits;
    return `https://wa.me/${digits}`;
  };

  return (
    <>
      <MobileBottomSheet
        isOpen={isOpen}
        onClose={onClose}
        maxWidthClass="max-w-[1280px]"
        desktopMaxHeightClass="sm:max-h-[92vh]"
        borderClass="border-slate-200"
        zIndexClass="z-[10000]"
      >
        {/* MODAL HEADER */}
        <div className="px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-100 bg-white flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100">
              <Icon name="user-check" size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base leading-tight truncate">
                Kelola Master Data Petugas
              </h3>
              <p className="hidden sm:block text-slate-500 text-xs mt-0.5 truncate">
                Database teknisi &amp; piket operasional lapangan PT DESNARUM JAYA AKASHA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSyncStarliteIkrs}
              disabled={isSyncingStarliteIkr || isLoading}
              className="p-2 sm:px-3 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50"
              title="Sinkronkan akun_ikr & partner_ikr_id dari API Starlite (GET /mitra/ikr)"
            >
              <Icon name="refresh-cw" size={13} className={isSyncingStarliteIkr ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">{isSyncingStarliteIkr ? 'Menyinkron...' : 'Sinkron IKR Starlite'}</span>
            </button>

            <button
              type="button"
              onClick={showForm ? () => { setShowForm(false); setIsProcessingPending(false); } : handleOpenAdd}
              className={`px-2.5 sm:px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${showForm
                ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                : 'bg-blue-600 text-white hover:bg-blue-700 shadow-xs'
                }`}
            >
              <Icon name={showForm ? "x" : "plus"} size={14} />
              <span className="sm:hidden">{showForm ? "Tutup" : "Tambah"}</span>
              <span className="hidden sm:inline">{showForm ? "Tutup Form" : "Tambah Petugas"}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              title="Tutup Modal"
              aria-label="Tutup modal petugas"
            >
              <Icon name="x" size={18} />
            </button>
          </div>
        </div>

        {/* KPI STATS STRIP (1-ROW HORIZONTAL SCROLL ON MOBILE, 4-COL GRID ON DESKTOP) */}
        <div className="flex overflow-x-auto no-scrollbar lg:grid lg:grid-cols-4 gap-2 sm:gap-3 px-3.5 sm:px-6 py-2.5 sm:py-3 bg-slate-50/70 border-b border-slate-100 shrink-0">
          <div className="bg-white px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-200/80 flex items-center gap-2 sm:gap-3 shrink-0 lg:shrink min-w-[155px] sm:min-w-[180px] lg:min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Icon name="users" size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums leading-none">{totalCount}</span>
                <span className="text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">Petugas</span>
              </div>
              <span className="sm:hidden text-[10px] text-slate-500 block mt-0.5 tabular-nums">
                {provCount} Prov · {assuranceCount} Assur
              </span>
              <span className="hidden sm:block text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                {provCount} Provisioning · {assuranceCount} Assurance
              </span>
            </div>
          </div>

          <div className="bg-white px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-200/80 flex items-center gap-2 sm:gap-3 shrink-0 lg:shrink min-w-[135px] sm:min-w-[160px] lg:min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Icon name="check-circle-2" size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-base sm:text-lg font-bold text-emerald-700 tabular-nums leading-none">{activeCount}</span>
                <span className="text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">Aktif</span>
              </div>
              {pendingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'Pending' ? 'ALL' : 'Pending')}
                  className="text-[10px] sm:text-[11px] font-bold text-amber-700 hover:underline truncate block mt-0.5 cursor-pointer text-left"
                >
                  {pendingCount} Pending
                </button>
              ) : (
                <span className="text-[10px] sm:text-[11px] text-slate-500 truncate block mt-0.5">Siap Bertugas</span>
              )}
            </div>
          </div>

          <div className="bg-white px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-200/80 flex items-center gap-2 sm:gap-3 shrink-0 lg:shrink min-w-[155px] sm:min-w-[175px] lg:min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Icon name="user-check" size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-base sm:text-lg font-bold text-blue-700 tabular-nums leading-none">{leaderCount}</span>
                <span className="text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">Leader</span>
              </div>
              <span className="text-[10px] sm:text-[11px] text-slate-500 truncate block mt-0.5 tabular-nums">
                {spvCount} SPV · {tlOnlyCount} TL Stasiun
              </span>
            </div>
          </div>

          <div className="bg-white px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-200/80 flex items-center gap-2 sm:gap-3 shrink-0 lg:shrink min-w-[140px] sm:min-w-[160px] lg:min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Icon name="map-pin" size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-base sm:text-lg font-bold text-indigo-700 tabular-nums leading-none">{uniqueStasiunCount}</span>
                <span className="text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">Stasiun</span>
              </div>
              <span className="text-[10px] sm:text-[11px] text-slate-500 truncate block mt-0.5">Area Kerja Aktif</span>
            </div>
          </div>
        </div>

        {/* BANNER ANTREAN REGISTRASI PENDING */}
        {pendingCount > 0 && (
          <div className="px-4 sm:px-6 py-2.5 bg-amber-50/90 border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 border border-amber-200/80 flex items-center justify-center shrink-0">
                <Icon name="clock" size={14} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-900 leading-tight">
                  {pendingCount} registrasi petugas baru menunggu persetujuan
                </p>
                <p className="text-[11px] text-amber-800/80 leading-tight mt-0.5">
                  Akun berstatus Pending otomatis muncul di baris paling atas. Klik Proses untuk menyesuaikan data sebelum menyetujui aktivasi.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'Pending' ? 'ALL' : 'Pending')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer shrink-0 border ${
                statusFilter === 'Pending'
                  ? 'bg-white text-amber-800 border-amber-300 hover:bg-amber-100/60'
                  : 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700 shadow-2xs'
              }`}
            >
              {statusFilter === 'Pending' ? 'Tampilkan Semua' : `Lihat Pending (${pendingCount})`}
            </button>
          </div>
        )}

        {/* FORM TAMBAH / EDIT / PROSES REGISTRASI PETUGAS */}
        {showForm && (
          <form onSubmit={handleSave} className={`relative z-40 px-4 sm:px-6 py-4 border-b max-h-[45vh] sm:max-h-none overflow-y-auto sm:overflow-visible shrink-0 animate-in slide-in-from-top duration-150 ${isProcessingPending ? 'bg-amber-50/45 border-amber-200/80' : 'bg-blue-50/40 border-blue-100'}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className={`font-bold text-xs flex items-center gap-1.5 ${isProcessingPending ? 'text-amber-900' : 'text-blue-900'}`}>
                  <Icon name={isProcessingPending ? "user-check" : editingId ? "edit" : "plus-circle"} size={15} className={isProcessingPending ? "text-amber-600" : "text-blue-600"} />
                  <span>
                    {isProcessingPending
                      ? `Proses Registrasi: ${formData.full_name}`
                      : editingId
                        ? `Edit Petugas: ${formData.full_name}`
                        : "Formulir Tambah Petugas Baru"}
                  </span>
                </div>
                {isProcessingPending && (
                  <p className="text-[11px] text-amber-800/85 mt-0.5">
                    Sesuaikan jabatan, stasiun, sektor, NIK, dan akun IKR di bawah ini lalu klik Simpan &amp; Setujui untuk mengaktifkan akun.
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Nama Lengkap */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-semibold"
                  required
                />
              </div>

              {/* Nama Panggilan */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nama Panggilan <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.nick_name}
                  onChange={(e) => setFormData({ ...formData, nick_name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-semibold"
                  required
                />
              </div>

              {/* Jabatan / Role */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Jabatan / Role <span className="text-rose-500">*</span>
                </label>
                <CustomSelect
                  value={formData.role}
                  onChange={(nextRole) => {
                    const isNextAdmin = String(nextRole || '').toLowerCase() === 'admin';
                    const isNextMulti = isMultiStasiunRole(nextRole);
                    setFormData((prev) => {
                      const prevStations = parseAreaKerjaList(prev.area_kerja).filter((s) => s !== 'Semua Area');
                      let nextArea = prev.area_kerja;
                      if (isNextAdmin) {
                        nextArea = 'Semua Area';
                      } else if (isNextMulti) {
                        nextArea = prevStations.length > 0 ? prevStations.join(', ') : STASIUN_OPTIONS[0];
                      } else {
                        nextArea = prevStations[0] || STASIUN_OPTIONS[0];
                      }

                      const nextSektor = isNextAdmin
                        ? 'Semua Area'
                        : (prev.sektor === 'Semua Area'
                            ? (STASIUN_SEKTOR_MAP[parseAreaKerjaList(nextArea)[0]] || 'Tengah')
                            : prev.sektor);

                      return {
                        ...prev,
                        role: nextRole,
                        area_kerja: nextArea,
                        sektor: nextSektor,
                      };
                    });
                  }}
                  options={[
                    ...(formData.role && !ROLE_OPTIONS.includes(formData.role)
                      ? [{ value: formData.role, label: `${formData.role} (Lama)` }]
                      : []),
                    ...ROLE_OPTIONS.map((r) => ({ value: r, label: r })),
                  ]}
                />
              </div>

              {/* Stasiun (Area Kerja) */}
              <div>
                <label className="flex items-center justify-between font-bold text-slate-700 mb-1">
                  <span>
                    Stasiun (Area Kerja) <span className="text-rose-500">*</span>
                  </span>
                  {isMultiStasiunRole(formData.role) && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80 leading-none">
                      Multi-pilih
                    </span>
                  )}
                </label>
                {isMultiStasiunRole(formData.role) ? (
                  <MultiSelectStasiun
                    selectedList={parseAreaKerjaList(formData.area_kerja).filter((s) => s !== 'Semua Area')}
                    currentSektor={formData.sektor}
                    onChange={(nextList) => {
                      const uniqueSectors = Array.from(
                        new Set(nextList.map((st) => STASIUN_SEKTOR_MAP[st]).filter(Boolean))
                      );
                      setFormData((prev) => ({
                        ...prev,
                        area_kerja: nextList.join(', '),
                        ...(uniqueSectors.length === 1 ? { sektor: uniqueSectors[0] } : {}),
                      }));
                    }}
                  />
                ) : (
                  <CustomSelect
                    value={formData.area_kerja}
                    onChange={(nextArea) => {
                      setFormData((prev) => ({
                        ...prev,
                        area_kerja: nextArea,
                        ...(nextArea === 'Semua Area'
                          ? { sektor: 'Semua Area' }
                          : STASIUN_SEKTOR_MAP[nextArea]
                            ? { sektor: STASIUN_SEKTOR_MAP[nextArea] }
                            : {}),
                      }));
                    }}
                    options={[
                      ...((String(formData.role || '').toLowerCase() === 'admin' || formData.area_kerja === 'Semua Area')
                        ? [{ value: 'Semua Area', label: 'Semua Area' }]
                        : []),
                      ...STASIUN_OPTIONS.map((s) => ({
                        value: s,
                        label: s,
                        badge: STASIUN_SEKTOR_MAP[s] || '',
                      })),
                    ]}
                  />
                )}
              </div>

              {/* Sektor */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Wilayah Sektor <span className="text-rose-500">*</span>
                </label>
                <CustomSelect
                  value={formData.sektor}
                  onChange={(nextSektor) => setFormData({ ...formData, sektor: nextSektor })}
                  options={[
                    ...((String(formData.role || '').toLowerCase() === 'admin' || formData.sektor === 'Semua Area')
                      ? [{ value: 'Semua Area', label: 'Semua Area' }]
                      : []),
                    ...SEKTOR_OPTIONS.map((s) => ({ value: s, label: s })),
                  ]}
                />
              </div>

              {/* No. Kontak WhatsApp */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">No. Kontak / WhatsApp</label>
                <input
                  type="text"
                  value={formData.kontak_hp}
                  onChange={(e) => setFormData({ ...formData, kontak_hp: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono"
                />
              </div>

              {/* Email */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Email Desnarum</label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono"
                />
              </div>

              {/* Akun IKR (Terhubung ke API Starlite /mitra/ikr — Custom Searchable Dropdown) */}
              <div className="relative z-[60]">
                <label className="block font-bold text-slate-700 mb-1">Akun IKR (Web Mitra)</label>
                {starliteIkrs.length > 0 ? (
                  <>
                    {isIkrDropdownOpen && (
                      <div
                        className="fixed inset-0 z-[55]"
                        onClick={() => {
                          setIsIkrDropdownOpen(false);
                          setIkrDropdownSearch('');
                        }}
                      />
                    )}
                    <div className="relative">
                      <input
                        type="text"
                        value={
                          isIkrDropdownOpen
                            ? ikrDropdownSearch
                            : (formData.akun_ikr || '')
                        }
                        onChange={(e) => {
                          setIkrDropdownSearch(e.target.value);
                          if (!isIkrDropdownOpen) setIsIkrDropdownOpen(true);
                        }}
                        onFocus={() => {
                          setIkrDropdownSearch('');
                          setIsIkrDropdownOpen(true);
                        }}
                        placeholder="-- Ketik atau pilih akun IKR --"
                        className={`w-full px-3 py-2 pr-8 bg-white border ${isIkrDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-300'
                          } rounded-lg outline-none focus:border-blue-500 font-medium text-xs text-slate-800`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setIkrDropdownSearch('');
                          setIsIkrDropdownOpen((v) => !v);
                        }}
                        className="absolute right-0 top-0 bottom-0 px-2.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        tabIndex={-1}
                      >
                        <Icon name={isIkrDropdownOpen ? 'chevron-up' : 'chevron-down'} size={14} />
                      </button>
                    </div>

                    {isIkrDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200/90 shadow-xl rounded-xl p-1.5 z-[65] overflow-y-auto overscroll-contain max-h-56 custom-scrollbar space-y-0.5">
                        <div
                          onClick={() => {
                            setFormData({ ...formData, partner_ikr_id: '', akun_ikr: '' });
                            setIkrDropdownSearch('');
                            setIsIkrDropdownOpen(false);
                          }}
                          className={`px-2.5 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between transition-colors ${!formData.partner_ikr_id && !formData.akun_ikr
                              ? 'bg-blue-50 text-blue-700 font-bold'
                              : 'text-slate-500 hover:bg-slate-50'
                            }`}
                        >
                          <span>-- Belum Ditautkan --</span>
                          {!formData.partner_ikr_id && !formData.akun_ikr && (
                            <Icon name="check" size={13} className="text-blue-600 shrink-0" />
                          )}
                        </div>

                        {filteredStarliteIkrs.map((ik) => {
                          const isSelected = String(formData.partner_ikr_id || '') === String(ik.id);
                          return (
                            <div
                              key={ik.id}
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  partner_ikr_id: String(ik.id),
                                  akun_ikr: ik.name
                                });
                                setIkrDropdownSearch('');
                                setIsIkrDropdownOpen(false);
                              }}
                              className={`px-2.5 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors border ${isSelected
                                  ? 'bg-blue-50/90 border-blue-200 text-blue-800 font-bold'
                                  : 'border-transparent hover:bg-slate-50 text-slate-700 font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className="truncate">{ik.name}</span>
                                {ik.isLead && (
                                  <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-indigo-100/80 text-indigo-800 font-bold leading-none shrink-0">
                                    Lead
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {ik.stationName && (
                                  <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold leading-none">
                                    {ik.stationName}
                                  </span>
                                )}
                                {isSelected && <Icon name="check" size={13} className="text-blue-600 shrink-0" />}
                              </div>
                            </div>
                          );
                        })}

                        {filteredStarliteIkrs.length === 0 && (
                          <div className="px-2.5 py-3 text-xs text-slate-400 italic text-center">
                            Akun IKR tidak ditemukan
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <input
                    type="text"
                    value={formData.akun_ikr}
                    onChange={(e) => setFormData({ ...formData, akun_ikr: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono"
                  />
                )}
              </div>

              {/* Status */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Status Akun</label>
                {isProcessingPending ? (
                  <div className="w-full px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-700 font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                    <span>Aktif (Saat Disetujui)</span>
                  </div>
                ) : (
                  <CustomSelect
                    value={formData.status}
                    onChange={(nextStatus) => setFormData({ ...formData, status: nextStatus })}
                    options={[
                      { value: 'Aktif', label: 'Aktif', dotClass: 'bg-emerald-500' },
                      { value: 'Pending', label: 'Pending (Menunggu Persetujuan)', dotClass: 'bg-amber-500' },
                      { value: 'Non-Aktif', label: 'Non-Aktif', dotClass: 'bg-rose-500' },
                    ]}
                  />
                )}
              </div>

              {/* NIK Kepegawaian */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">NIK Kepegawaian</label>
                <input
                  type="text"
                  value={formData.nik}
                  onChange={(e) => setFormData({ ...formData, nik: e.target.value })}
                  placeholder="Cth: 260404"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono tabular-nums"
                />
              </div>

              {/* Password Login */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Password Login</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    placeholder="Default: dja123!"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 pr-9 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-0 top-0 bottom-0 px-2.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    tabIndex={-1}
                  >
                    <Icon name={showPassword ? 'eye-off' : 'eye'} size={14} />
                  </button>
                </div>
              </div>
            </div>

            <div className={`flex justify-end gap-2 mt-4 pt-3 border-t ${isProcessingPending ? 'border-amber-200/70' : 'border-blue-200/60'}`}>
              <button
                type="button"
                onClick={() => { setShowForm(false); setIsProcessingPending(false); }}
                className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded-xl font-bold text-xs cursor-pointer transition-all"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className={`px-5 py-2 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all disabled:opacity-50 ${
                  isProcessingPending
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {isSubmitting ? (
                  <Icon name="refresh-cw" size={13} className="animate-spin" />
                ) : isProcessingPending ? (
                  <Icon name="check" size={13} />
                ) : null}
                <span>
                  {isProcessingPending
                    ? "Simpan & Setujui"
                    : editingId
                      ? "Simpan Perubahan"
                      : "Tambahkan Petugas"}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* SEARCH & FILTERS TOOLBAR */}
        <div className="relative z-30 px-3.5 sm:px-6 py-2.5 sm:py-3 bg-white border-b border-slate-100 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 sm:gap-2.5 text-xs shrink-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
            <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari NIK, nama, panggilan, stasiun, no HP, akun IKR..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-500 transition-all font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded"
              >
                <Icon name="x" size={13} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-2 w-full sm:w-auto">
            {/* Filter Stasiun */}
            <div className="min-w-0 sm:min-w-[148px]">
              <CustomSelect
                variant="filter"
                value={stasiunFilter}
                onChange={setStasiunFilter}
                menuMinWidth="min-w-[190px]"
                options={[
                  { value: 'ALL', label: 'Semua Stasiun' },
                  ...(petugasList.some(p => p.area_kerja === 'Semua Area')
                    ? [{ value: 'Semua Area', label: 'Semua Area' }]
                    : []),
                  ...STASIUN_OPTIONS.map(s => ({ value: s, label: s, badge: STASIUN_SEKTOR_MAP[s] || '' })),
                ]}
              />
            </div>

            {/* Filter Sektor */}
            <div className="min-w-0 sm:min-w-[132px]">
              <CustomSelect
                variant="filter"
                align="right"
                value={sektorFilter}
                onChange={setSektorFilter}
                menuMinWidth="min-w-[155px]"
                options={[
                  { value: 'ALL', label: 'Semua Sektor' },
                  ...(petugasList.some(p => p.sektor === 'Semua Area')
                    ? [{ value: 'Semua Area', label: 'Semua Area' }]
                    : []),
                  ...SEKTOR_OPTIONS.map(s => ({ value: s, label: `Sektor ${s}` })),
                ]}
              />
            </div>

            {/* Filter Jabatan */}
            <div className="min-w-0 sm:min-w-[148px]">
              <CustomSelect
                variant="filter"
                value={roleFilter}
                onChange={setRoleFilter}
                menuMinWidth="min-w-[185px]"
                options={[
                  { value: 'ALL', label: 'Semua Jabatan' },
                  ...roleFilterOptions.map(r => ({ value: r, label: r })),
                ]}
              />
            </div>

            {/* Filter Status */}
            <div className="min-w-0 sm:min-w-[130px]">
              <CustomSelect
                variant="filter"
                align="right"
                value={statusFilter}
                onChange={setStatusFilter}
                menuMinWidth="min-w-[160px]"
                options={[
                  { value: 'ALL', label: 'Semua Status' },
                  { value: 'Pending', label: pendingCount > 0 ? `Pending (${pendingCount})` : 'Pending', dotClass: 'bg-amber-500' },
                  { value: 'Aktif', label: 'Aktif', dotClass: 'bg-emerald-500' },
                  { value: 'Non-Aktif', label: 'Non-Aktif', dotClass: 'bg-rose-500' },
                ]}
              />
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStasiunFilter('ALL');
                  setSektorFilter('ALL');
                  setRoleFilter('ALL');
                  setStatusFilter('ALL');
                }}
                className="px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200/70 transition-colors cursor-pointer"
                title="Reset semua filter"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* LIST BODY (MOBILE CARDS + DESKTOP TABLE) */}
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar scroll-pt-10">
          {/* Mobile Card List (< sm) */}
          <div className="sm:hidden p-2.5 space-y-2 bg-slate-50/50">
            {isLoading ? (
              <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
                <Icon name="refresh-cw" size={22} className="animate-spin mx-auto mb-2 text-blue-600" />
                <span className="text-xs">Memuat master data petugas...</span>
              </div>
            ) : filteredList.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
                <Icon name="users" size={26} className="mx-auto mb-1.5 text-slate-300" />
                <p className="font-semibold text-xs text-slate-600">Tidak ada petugas ditemukan</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Coba ubah kata kunci pencarian atau filter di atas.</p>
              </div>
            ) : (
              filteredList.map((p) => {
                const statusLower = String(p.status || 'Aktif').trim().toLowerCase();
                const isPending = statusLower === 'pending';
                const isActive = statusLower === 'aktif';
                const roleBadge = getRoleBadge(p.role);
                const waUrl = formatWaLink(p.kontak_hp);

                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3 shadow-2xs space-y-2 ${isPending ? 'bg-amber-50/60 border-amber-200/80' : 'bg-white border-slate-200/80'}`}
                  >
                    {/* Header Kartu: Avatar + Nama + NIK + Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0 border border-blue-100">
                          {(p.nick_name || p.full_name || '?').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="font-bold text-slate-800 text-xs leading-snug truncate">
                              {p.full_name || '-'}
                            </span>
                            {p.nick_name && (
                              <span className="text-[10.5px] font-medium text-slate-400 shrink-0">
                                ({p.nick_name})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="px-1.5 py-0 rounded bg-blue-50 text-blue-700 text-[10px] font-mono font-bold border border-blue-200/70 tabular-nums">
                              {p.nik || '-'}
                            </span>
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0 rounded text-[10px] font-semibold border ${roleBadge.bg}`}>
                              {roleBadge.label}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleStatus(p)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer shrink-0 ${
                          isPending
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isPending ? 'bg-amber-500 animate-pulse' : isActive ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                        <span>{isPending ? 'Pending' : isActive ? 'Aktif' : 'Non-Aktif'}</span>
                      </button>
                    </div>

                    {/* Area Kerja, Sektor, Kontak & Akun IKR */}
                    <div className="flex items-center justify-between gap-2 text-[10.5px] pt-1.5 border-t border-slate-100 flex-wrap">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="font-semibold text-slate-700">{p.area_kerja || '-'}</span>
                        {p.sektor && (
                          <span className={`px-1.5 py-0 rounded text-[9.5px] font-semibold border ${getSektorBadge(p.sektor)}`}>
                            {p.sektor === 'Semua Area' ? 'Semua Area' : `Sektor ${p.sektor}`}
                          </span>
                        )}
                      </div>
                      {p.kontak_hp && (
                        waUrl ? (
                          <a href={waUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-700 font-mono font-semibold">
                            <Icon name="phone" size={10} />
                            <span>{p.kontak_hp}</span>
                          </a>
                        ) : (
                          <span className="font-mono text-slate-600">{p.kontak_hp}</span>
                        )
                      )}
                    </div>

                    {/* Footer Kartu: Email / Akun IKR + Aksi */}
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {p.akun_ikr && (
                          <div className="flex items-center gap-1 text-[10px] font-mono text-slate-600 truncate">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${p.partner_ikr_id ? 'bg-emerald-500' : 'bg-amber-400'}`}></span>
                            <span className="truncate">{p.akun_ikr}</span>
                          </div>
                        )}
                        {p.email && (
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {p.email}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => handleProcessPending(p)}
                            className="h-7 px-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                          >
                            <Icon name="user-check" size={12} />
                            <span>Proses</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleEdit(p)}
                            className="h-7 px-2.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                          >
                            <Icon name="edit" size={12} />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                          title={isPending ? "Tolak & Hapus Registrasi" : "Hapus Petugas"}
                        >
                          <Icon name="trash-2" size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <table className="hidden sm:table w-full text-left text-xs border-separate border-spacing-0 min-w-[920px]">
            <thead className="bg-slate-50 text-[10.5px] font-bold uppercase text-slate-500 sticky top-0 z-10 tracking-wider">
              <tr className="[&>th]:border-b [&>th]:border-slate-200">
                <th className="py-2.5 pl-4 sm:pl-6 pr-3 text-left min-w-[330px]">Nama &amp; NIK</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[165px]">Jabatan</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[135px]">Area Kerja</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[140px]">Kontak</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[165px]">Akun IKR</th>
                <th className="py-2.5 px-2.5 text-center whitespace-nowrap w-[92px]">Status</th>
                <th className="py-2.5 pl-2.5 pr-4 sm:pr-6 text-center whitespace-nowrap w-[80px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-b [&>tr>td]:border-slate-100 [&>tr:last-child>td]:border-b-0">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="refresh-cw" size={22} className="animate-spin mx-auto mb-2 text-blue-600" />
                    <span>Memuat master data petugas...</span>
                  </td>
                </tr>
              ) : filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="users" size={26} className="mx-auto mb-1.5 text-slate-300" />
                    <p className="font-semibold text-slate-600">Tidak ada petugas ditemukan</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Coba ubah kata kunci pencarian atau filter di atas.</p>
                  </td>
                </tr>
              ) : (
                filteredList.map((p) => {
                  const statusLower = String(p.status || 'Aktif').trim().toLowerCase();
                  const isPending = statusLower === 'pending';
                  const isActive = statusLower === 'aktif';
                  const roleBadge = getRoleBadge(p.role);
                  const waUrl = formatWaLink(p.kontak_hp);

                  return (
                    <tr key={p.id} className={isPending ? 'bg-amber-50/45 hover:bg-amber-50/80 transition-colors' : 'hover:bg-slate-50/90 transition-colors'}>
                      {/* 1. Nama (Panggilan), NIK & Email */}
                      <td className="py-2.5 pl-4 sm:pl-6 pr-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0 border border-blue-100">
                            {(p.nick_name || p.full_name || '?').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="font-bold text-slate-800 text-[12.5px] leading-snug truncate" title={p.full_name}>
                                {p.full_name || '-'}
                              </span>
                              {p.nick_name && (
                                <span className="text-[11px] font-medium text-slate-400 leading-snug shrink-0">
                                  ({p.nick_name})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 min-w-0">
                              <span className="inline-block w-[54px] text-center px-1 py-0 rounded bg-blue-50 text-blue-700 text-[10px] font-mono font-bold border border-blue-200/70 shrink-0 tabular-nums" title="NIK Kepegawaian">
                                {p.nik || '-'}
                              </span>
                              {p.email && (
                                <span className="text-[10.5px] text-slate-400 font-mono truncate min-w-0" title={p.email}>
                                  {p.email}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Jabatan / Role */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${roleBadge.bg}`}>
                          <Icon
                            name={
                              (p.role || '').toLowerCase().includes('admin')
                                ? 'shield'
                                : (p.role || '').toLowerCase().includes('leader') || (p.role || '').toLowerCase().includes('spv')
                                  ? 'user-check'
                                  : ((p.role || '').toLowerCase().includes('assurance') || (p.role || '').toLowerCase().includes('sat'))
                                    ? 'wrench'
                                    : 'zap'
                            }
                            size={11}
                            className="shrink-0"
                          />
                          <span>{roleBadge.label}</span>
                        </span>
                      </td>

                      {/* 3. Stasiun & Sektor */}
                      <td className="py-2.5 px-3">
                        <div className="space-y-0.5 max-w-[210px]">
                          <div className="text-slate-800 font-semibold text-xs leading-snug break-words" title={p.area_kerja || '-'}>
                            {p.area_kerja || '-'}
                          </div>
                          {p.sektor && (
                            <span className={`inline-block px-1.5 py-0 rounded text-[10px] font-semibold border whitespace-nowrap ${getSektorBadge(p.sektor)}`}>
                              {p.sektor === 'Semua Area' ? 'Semua Area' : `Sektor ${p.sektor}`}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 4. Kontak & WhatsApp */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {p.kontak_hp ? (
                          waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-800 hover:underline font-mono text-[11.5px] font-medium tabular-nums transition-colors whitespace-nowrap"
                              title={`WhatsApp: ${p.kontak_hp}`}
                            >
                              <Icon name="phone" size={11} className="text-emerald-600 shrink-0" />
                              <span>{p.kontak_hp}</span>
                            </a>
                          ) : (
                            <span className="font-mono text-slate-600 text-[11.5px] tabular-nums whitespace-nowrap">{p.kontak_hp}</span>
                          )
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* 5. Akun IKR */}
                      <td className="py-2.5 px-3 whitespace-nowrap max-w-[190px]">
                        {p.akun_ikr ? (
                          <div className="flex items-center gap-1.5 min-w-0" title={p.partner_ikr_id ? `${p.akun_ikr} · Terhubung ke API Starlite` : `${p.akun_ikr} · Belum sinkron ID Starlite`}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${p.partner_ikr_id ? 'bg-emerald-500' : 'bg-amber-400'}`}></span>
                            <span className="font-mono text-[11px] font-medium text-slate-700 truncate block">
                              {p.akun_ikr}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* 6. Status Toggle */}
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(p)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border cursor-pointer transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            isPending
                              ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                              : isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                          }`}
                          title={isPending ? 'Klik untuk memproses & menyetujui registrasi akun ini' : 'Klik untuk ubah status aktif / non-aktif'}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPending ? 'bg-amber-500 animate-pulse' : isActive ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                          <span>{isPending ? 'Pending' : isActive ? 'Aktif' : 'Non-Aktif'}</span>
                        </button>
                      </td>

                      {/* 7. Aksi */}
                      <td className="py-2.5 pl-2.5 pr-4 sm:pr-6 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          {isPending ? (
                            <button
                              type="button"
                              onClick={() => handleProcessPending(p)}
                              className="h-7 px-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 flex items-center justify-center gap-1 text-[11px] font-bold transition-colors cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                              title="Proses & Sesuaikan Data Registrasi"
                              aria-label={`Proses registrasi ${p.full_name || 'petugas'}`}
                            >
                              <Icon name="user-check" size={12} />
                              <span>Proses</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleEdit(p)}
                              className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                              title="Edit Data Petugas"
                              aria-label={`Edit data ${p.full_name || 'petugas'}`}
                            >
                              <Icon name="edit" size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            title={isPending ? "Tolak & Hapus Registrasi" : "Hapus Petugas"}
                            aria-label={isPending ? `Tolak registrasi ${p.full_name || 'petugas'}` : `Hapus ${p.full_name || 'petugas'}`}
                          >
                            <Icon name="trash-2" size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* MODAL FOOTER */}
        <div className="p-3.5 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span>
            Menampilkan <strong className="text-slate-700">{filteredList.length}</strong> dari{' '}
            <strong className="text-slate-700">{totalCount}</strong> petugas
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold cursor-pointer transition-colors"
          >
            Tutup
          </button>
        </div>
      </MobileBottomSheet>

      {/* Toast */}
      {isOpen && toast && ReactDOM.createPortal(
        <div className={`fixed top-5 right-5 z-[10001] px-4 py-2.5 rounded-xl shadow-md border text-xs font-bold flex items-center gap-2 ${toast.type === 'error'
          ? 'bg-rose-600 text-white border-rose-700'
          : 'bg-emerald-600 text-white border-emerald-700'
          }`}>
          <Icon name={toast.type === 'error' ? 'alert-triangle' : 'check-circle-2'} size={15} className="shrink-0" />
          <span>{toast.message}</span>
        </div>,
        document.body
      )}

      {/* CONFIRM DELETE MODAL */}
      {deleteTarget && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[10002] flex justify-center items-center p-4">
          <div className="fixed inset-0 bg-slate-950/75 transition-opacity" onClick={() => setDeleteTarget(null)} />
          <div className="relative z-10 bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 border border-slate-200 text-center animate-in zoom-in-95 duration-150 my-auto">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <Icon name="trash-2" size={22} />
            </div>
            <h3 className="font-bold text-slate-800 text-base mb-1">Hapus Data Petugas</h3>
            <p className="text-xs text-slate-500 mb-5">
              Apakah Anda yakin ingin menghapus petugas <b>{deleteTarget.full_name}</b> ({deleteTarget.nick_name}) dari sistem?
            </p>
            <div className="flex gap-2 justify-center">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs cursor-pointer shadow-xs"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
