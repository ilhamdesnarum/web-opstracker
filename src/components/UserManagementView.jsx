import React, { useState, useEffect, useMemo, useDeferredValue, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';
import { supabase } from '../supabaseClient';
import { logActivity as recordActivityLog } from '../services/activityLogService';
import { formatHumanErrorMessage } from '../utils';

const ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin (Akses Penuh)', shortLabel: 'Admin', color: 'purple' },
  { value: 'supervisor', label: 'Supervisor (Pengawas Sektor)', shortLabel: 'Supervisor', color: 'indigo' },
  { value: 'team_leader', label: 'Team Leader (Stasiun)', shortLabel: 'Team Leader', color: 'blue' },
  { value: 'helpdesk', label: 'Helpdesk (Tiket & Dispatch)', shortLabel: 'Helpdesk', color: 'amber' }
];

const SEKTOR_OPTIONS = [
  { value: 'Semua', label: 'Semua Sektor' },
  { value: 'Barat', label: 'Wilayah Barat' },
  { value: 'Tengah', label: 'Wilayah Tengah' },
  { value: 'Timur', label: 'Wilayah Timur' }
];

const STASIUN_LIST = [
  'Semua',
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

// Cache singleton format waktu audit log agar rendering ribuan baris super cepat
const INDO_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const logTimeCache = new Map();

function formatLogTime(dateStr) {
  if (!dateStr) return { formatted: '-', relative: '' };

  let entry = logTimeCache.get(dateStr);
  if (!entry) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) {
      entry = { timestamp: 0, formatted: String(dateStr) };
    } else {
      const day = d.getDate();
      const month = INDO_MONTHS_SHORT[d.getMonth()] || '';
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, '0');
      const minutes = String(d.getMinutes()).padStart(2, '0');
      entry = {
        timestamp: d.getTime(),
        formatted: `${day} ${month} ${year}, ${hours}:${minutes} WIB`
      };
    }
    if (logTimeCache.size > 3000) logTimeCache.clear();
    logTimeCache.set(dateStr, entry);
  }

  if (!entry.timestamp) return { formatted: entry.formatted, relative: '' };

  const diffMs = Date.now() - entry.timestamp;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  let relative = '';
  if (diffMins < 1) relative = 'Baru saja';
  else if (diffMins < 60) relative = `${diffMins} mnt lalu`;
  else if (diffHours < 24) relative = `${diffHours} jam lalu`;
  else if (diffDays === 1) relative = 'Kemarin';
  else if (diffDays < 7) relative = `${diffDays} hari lalu`;
  else relative = `${Math.floor(diffDays / 7)} mgg lalu`;

  return { formatted: entry.formatted, relative };
}

function colorizeJsonValue(val) {
  const trimmed = (val || '').trim();
  if (trimmed.startsWith('"')) {
    return <span className="text-emerald-300">{val}</span>;
  }
  if (trimmed.startsWith('true') || trimmed.startsWith('false')) {
    return <span className="text-purple-400 font-bold">{val}</span>;
  }
  if (trimmed.startsWith('null')) {
    return <span className="text-rose-400 font-bold">{val}</span>;
  }
  if (trimmed !== '' && !isNaN(Number(trimmed.replace(',', '')))) {
    return <span className="text-amber-300 font-semibold">{val}</span>;
  }
  return <span className="text-slate-300">{val}</span>;
}

function renderJsonCodeView(obj) {
  let safeObj = obj;
  if (typeof obj === 'string') {
    try {
      safeObj = JSON.parse(obj);
    } catch {
      safeObj = { raw: obj };
    }
  } else if (!obj || typeof obj !== 'object') {
    safeObj = { value: obj };
  }

  const jsonStr = JSON.stringify(safeObj, null, 2) || '{}';
  const lines = jsonStr.split('\n');

  return (
    <div className="flex font-mono text-xs">
      {/* Line numbers */}
      <div className="select-none text-slate-500 pr-3.5 text-right border-r border-slate-700/80 shrink-0 font-mono">
        {lines.map((_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      {/* Code content */}
      <div className="pl-3.5 overflow-x-auto flex-1 font-mono">
        {lines.map((line, i) => {
          const keyMatch = line.match(/^(\s*)(".*?")(\s*:\s*)(.*)$/);
          if (keyMatch) {
            const [, indent, key, colon, val] = keyMatch;
            return (
              <div key={i} className="whitespace-pre">
                {indent}
                <span className="text-sky-300 font-semibold">{key}</span>
                <span className="text-slate-400">{colon}</span>
                {colorizeJsonValue(val)}
              </div>
            );
          }
          return (
            <div key={i} className="whitespace-pre text-slate-300">
              {line}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function getRoleBadge(role) {
  switch (role) {
    case 'admin':
      return { label: 'Admin', className: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'supervisor':
      return { label: 'Supervisor', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'team_leader':
      return { label: 'Team Leader', className: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'helpdesk':
      return { label: 'Helpdesk', className: 'bg-amber-50 text-amber-700 border-amber-200' };
    default:
      return { label: role || '-', className: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

function getSektorBadge(sektor) {
  switch (sektor) {
    case 'Barat':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Tengah':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'Timur':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getLogActionBadge(action) {
  const actionStr = typeof action === 'string' ? action : String(action || '-');
  const safeLabel = actionStr.replace(/_/g, ' ');

  switch (actionStr) {
    case 'LOGIN':
      return { label: 'Login', icon: 'log-in', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'LOGOUT':
      return { label: 'Logout', icon: 'log-out', className: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'SYSTEM_SETUP':
      return { label: 'System Setup', icon: 'settings', className: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'USER_MANAGEMENT':
      return { label: 'User Management', icon: 'user-check', className: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'UPDATE_STATUS':
      return { label: 'Update Status', icon: 'toggle-left', className: 'bg-amber-50 text-amber-700 border-amber-200' };
    case 'DELETE_USER':
    case 'DELETE_PETUGAS':
    case 'HAPUS_PELANGGAN':
      return { label: safeLabel, icon: 'trash-2', className: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'UPDATE_PELANGGAN':
    case 'UPDATE_PETUGAS':
      return { label: safeLabel, icon: 'edit', className: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
    case 'MASS_UPDATE_PELANGGAN':
      return { label: 'Mass Update Pelanggan', icon: 'layers', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'TAMBAH_PELANGGAN':
      return { label: 'Tambah Pelanggan', icon: 'user-plus', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'SYNC_PARTNER_CANCEL':
      return { label: 'Sync Partner Batal', icon: 'refresh-cw', className: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'SYNC_PARTNER_AKTIF':
      return { label: 'Sync Partner Aktif', icon: 'check-circle-2', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'SYNC_PARTNER_NEW':
      return { label: 'Sync Partner Baru', icon: 'user-plus', className: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'SYNC_PARTNER_DISMANTLE':
      return { label: 'Sync Partner Dismantle', icon: 'wrench', className: 'bg-orange-50 text-orange-700 border-orange-200' };
    case 'SYNC_PARTNER_SALES':
      return { label: 'Sync Partner Sales', icon: 'users', className: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
    case 'SYNC_PARTNER_DATA':
      return { label: 'Sync Partner Data', icon: 'refresh-cw', className: 'bg-purple-50 text-purple-700 border-purple-200' };
    default:
      return { label: safeLabel, icon: 'activity', className: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

function getLogModuleBadge(module) {
  const modStr = typeof module === 'string' ? module : String(module || 'Umum');
  switch (modStr) {
    case 'Kelola Pengguna':
    case 'Management User':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'Autentikasi':
    case 'Auth':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Data Pelanggan':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Monitoring Tim':
      return 'bg-cyan-50 text-cyan-700 border-cyan-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export default function UserManagementView({ currentUser }) {
  // Guard proteksi hak akses: Hanya Administrator yang berhak mengakses
  const isSuperAdmin = currentUser?.role === 'admin';

  // Main Tab State: 'users' (Daftar Pengguna) | 'logs' (Log Activity)
  const [activeMainTab, setActiveMainTab] = useState('users');

  const [usersData, setUsersData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  // Activity Logs State
  const [activityLogs, setActivityLogs] = useState([]);
  const [totalLogsCount, setTotalLogsCount] = useState(0);
  const [isLogsLoading, setIsLogsLoading] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const logItemsPerPage = 15;
  const [selectedLogModal, setSelectedLogModal] = useState(null);
  const [logSearch, setLogSearch] = useState('');
  const deferredLogSearch = useDeferredValue(logSearch);
  const [selectedLogRoles, setSelectedLogRoles] = useState([]);
  const [selectedLogSektors, setSelectedLogSektors] = useState([]);
  const [selectedLogModules, setSelectedLogModules] = useState([]);
  const [openLogDropdown, setOpenLogDropdown] = useState(null); // null | 'roleSektor' | 'modul'
  const logTableHeaderRef = useRef(null);

  useEffect(() => {
    if (!openLogDropdown) return;
    const handleClickOutside = (e) => {
      if (logTableHeaderRef.current && !logTableHeaderRef.current.contains(e.target)) {
        setOpenLogDropdown(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpenLogDropdown(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openLogDropdown]);

  // Filters & Search Pengguna
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [userSektorFilter, setUserSektorFilter] = useState('all');
  const [userStasiunFilter, setUserStasiunFilter] = useState('all');
  const [userStatusFilter, setUserStatusFilter] = useState('all');
  const [userPage, setUserPage] = useState(1);
  const userItemsPerPage = 10;

  // Form State
  const [showUserForm, setShowUserForm] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  // Delete Confirm Modal State
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null
  });

  const [userForm, setUserForm] = useState({
    username: '',
    password: '',
    name: '',
    role: 'team_leader',
    sektor: 'Semua',
    stasiun: 'Semua',
    status: 'active'
  });

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // 1. Fetch Users dari Supabase
  const fetchUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('Gagal fetch users:', error);
        showToast('Gagal memuat data users: ' + error.message, 'error');
      } else {
        setUsersData(data || []);
      }
    } catch (err) {
      console.error('Fetch users error:', err);
      showToast('Terjadi kesalahan memuat data: ' + err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // 2. Fetch Activity Logs dari Supabase (Capped to 300 recent logs on-demand)
  const fetchActivityLogs = useCallback(async (forceRefresh = false) => {
    setIsLogsLoading(true);
    try {
      const { data, count, error } = await supabase
        .from('activity_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(300);

      if (error) throw error;

      setActivityLogs(data || []);
      if (typeof count === 'number') {
        setTotalLogsCount(count);
      } else if (data) {
        setTotalLogsCount(data.length);
      }
    } catch (err) {
      console.error('Fetch activity logs error:', err);
      showToast('Terjadi kesalahan memuat log: ' + err.message, 'error');
    } finally {
      setIsLogsLoading(false);
    }
  }, []);

  // Handler muat lebih banyak log secara bertahap (paging chunk 200)
  const handleLoadMoreLogs = async () => {
    if (isLogsLoading) return;
    setIsLogsLoading(true);
    try {
      const start = activityLogs.length;
      const limit = 200;
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .range(start, start + limit - 1);

      if (error) throw error;
      if (data && data.length > 0) {
        setActivityLogs(prev => [...prev, ...data]);
      }
    } catch (err) {
      console.error('Load more logs error:', err);
      showToast('Gagal memuat log tambahan: ' + err.message, 'error');
    } finally {
      setIsLogsLoading(false);
    }
  };

  // Muat data users saat pertama kali masuk + count exact hemat bandwidth
  useEffect(() => {
    if (!isSuperAdmin) return;
    fetchUsers();
    supabase
      .from('activity_logs')
      .select('*', { count: 'exact', head: true })
      .then(({ count }) => {
        if (typeof count === 'number') setTotalLogsCount(count);
      })
      .catch(() => {});
  }, [isSuperAdmin, fetchUsers]);

  // Muat data activity logs secara lazy HANYA saat tab 'logs' dibuka pertama kali
  useEffect(() => {
    if (!isSuperAdmin) return;
    if (activeMainTab === 'logs' && activityLogs.length === 0 && !isLogsLoading) {
      fetchActivityLogs();
    }
  }, [isSuperAdmin, activeMainTab, activityLogs.length, isLogsLoading, fetchActivityLogs]);

  // Helper Mencatat Log Aktivitas ke Supabase
  const logActivity = async (action, description, metadata = null) => {
    try {
      const saved = await recordActivityLog({
        module: 'Kelola Pengguna',
        action,
        description,
        metadata
      });
      if (saved) {
        setActivityLogs(prev => [saved, ...prev]);
      }
    } catch (err) {
      console.warn('Gagal mencatat log aktivitas:', err);
    }
  };

  // Handler Copy Password
  const handleCopyPassword = (text, id) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast('Password disalin ke clipboard!', 'success');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleRevealPassword = (id) => {
    setRevealedPasswords(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const handleOpenCreateModal = () => {
    setUserForm({
      username: '',
      password: '',
      name: '',
      role: 'team_leader',
      sektor: 'Semua',
      stasiun: 'Semua',
      status: 'active'
    });
    setEditingUserId(null);
    setShowUserPassword(false);
    setShowUserForm(true);
  };

  const handleEditUser = (user) => {
    setUserForm({
      username: user.username || '',
      password: user.password || '',
      name: user.name || '',
      role: user.role || 'team_leader',
      sektor: user.sektor || 'Semua',
      stasiun: user.stasiun || 'Semua',
      status: user.status || 'active'
    });
    setShowUserPassword(false);
    setEditingUserId(user.id);
    setShowUserForm(true);
  };

  const handleSaveUser = async () => {
    if (!userForm.username || !userForm.name) {
      showToast('Mohon lengkapi Username dan Nama Lengkap!', 'error');
      return;
    }

    if (!editingUserId && !userForm.password) {
      showToast('Password wajib diisi untuk pengguna baru!', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingUserId) {
        // Update user
        const updatePayload = {
          username: userForm.username.toLowerCase().trim(),
          name: userForm.name.trim(),
          role: userForm.role,
          sektor: userForm.sektor,
          stasiun: userForm.stasiun,
          status: userForm.status || 'active'
        };
        if (userForm.password && userForm.password.trim()) {
          updatePayload.password = userForm.password.trim();
        }

        const { error } = await supabase
          .from('users')
          .update(updatePayload)
          .eq('id', editingUserId);

        if (error) throw error;

        setUsersData(prev => prev.map(u => {
          if (u.id === editingUserId) {
            return { ...u, ...updatePayload };
          }
          return u;
        }));

        showToast(`Data pengguna @${userForm.username} berhasil diperbarui!`, 'success');
        await logActivity(
          'USER_MANAGEMENT',
          `Memperbarui profil pengguna @${userForm.username} (${userForm.name}) role ${userForm.role} sektor ${userForm.sektor}`,
          { username: userForm.username, name: userForm.name, role: userForm.role, sektor: userForm.sektor, stasiun: userForm.stasiun, status: userForm.status }
        );
      } else {
        // Create user
        const newUserId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
          ? crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
              const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
              return v.toString(16);
            });

        const insertPayload = {
          id: newUserId,
          username: userForm.username.toLowerCase().trim(),
          password: userForm.password.trim(),
          name: userForm.name.trim(),
          role: userForm.role,
          sektor: userForm.sektor,
          stasiun: userForm.stasiun,
          status: userForm.status || 'active',
          created_at: new Date().toISOString()
        };

        const { data, error } = await supabase
          .from('users')
          .insert([insertPayload])
          .select();

        if (error) throw error;

        const newUser = data && data[0]
          ? data[0]
          : insertPayload;

        setUsersData(prev => [newUser, ...prev]);
        showToast(`Pengguna baru @${userForm.username} berhasil didaftarkan!`, 'success');
        await logActivity(
          'USER_MANAGEMENT',
          `Menambahkan pengguna baru: ${insertPayload.name} (@${insertPayload.username}) sebagai ${insertPayload.role} di sektor ${insertPayload.sektor}`,
          { username: insertPayload.username, role: insertPayload.role, sektor: insertPayload.sektor, stasiun: insertPayload.stasiun }
        );
      }

      setShowUserForm(false);
      setEditingUserId(null);
    } catch (err) {
      console.error("Save user error:", err);
      showToast(formatHumanErrorMessage(err, 'Gagal menyimpan pengguna'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleUserStatus = async (user) => {
    const newStatus = user.status === 'active' ? 'inactive' : 'active';
    try {
      const { error } = await supabase
        .from('users')
        .update({ status: newStatus })
        .eq('id', user.id);

      if (error) throw error;

      setUsersData(prev => prev.map(u => u.id === user.id ? { ...u, status: newStatus } : u));
      showToast(`Status @${user.username} diubah menjadi ${newStatus === 'active' ? 'AKTIF' : 'NON-AKTIF'}!`, 'success');
      await logActivity(
        'UPDATE_STATUS',
        `Mengubah status akun pengguna @${user.username} (${user.name}) menjadi ${newStatus === 'active' ? 'AKTIF' : 'NON-AKTIF'}`,
        { username: user.username, status: newStatus }
      );
    } catch (err) {
      console.error("Toggle user status error:", err);
      showToast(formatHumanErrorMessage(err, 'Gagal mengubah status'), 'error');
    }
  };

  const handleDeleteUser = (user) => {
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Pengguna',
      message: `Apakah Anda yakin ingin menghapus akun @${user.username} (${user.name}) secara permanen dari sistem OpsTracker?`,
      onConfirm: async () => {
        try {
          const { error } = await supabase
            .from('users')
            .delete()
            .eq('id', user.id);

          if (error) throw error;

          setUsersData(prev => prev.filter(u => u.id !== user.id));
          showToast(`Akun user @${user.username} berhasil dihapus!`, 'success');
          await logActivity(
            'DELETE_USER',
            `Menghapus akun pengguna @${user.username} (${user.name}) secara permanen`,
            { username: user.username, role: user.role, sektor: user.sektor }
          );
        } catch (err) {
          console.error("Delete user error:", err);
          showToast(formatHumanErrorMessage(err, 'Gagal menghapus pengguna'), 'error');
        } finally {
          setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
        }
      }
    });
  };

  const resetAllFilters = () => {
    setUserSearch('');
    setUserRoleFilter('all');
    setUserSektorFilter('all');
    setUserStasiunFilter('all');
    setUserStatusFilter('all');
    setUserPage(1);
  };

  const hasActiveFilters = Boolean(
    userSearch ||
    userRoleFilter !== 'all' ||
    userSektorFilter !== 'all' ||
    userStasiunFilter !== 'all' ||
    userStatusFilter !== 'all'
  );

  const deferredUserSearch = useDeferredValue(userSearch);

  // Pre-index lowercase search string untuk setiap user agar filter instan
  const userSearchMap = useMemo(() => {
    const map = new Map();
    usersData.forEach(u => {
      const str = [u.username, u.name, u.role, u.sektor, u.stasiun].filter(Boolean).join(' ').toLowerCase();
      map.set(u.id, str);
    });
    return map;
  }, [usersData]);

  // Filter Data Pengguna (60 FPS non-blocking)
  const filteredUsers = useMemo(() => {
    const q = deferredUserSearch.toLowerCase().trim();
    return usersData.filter(u => {
      if (q) {
        const searchStr = userSearchMap.get(u.id) || '';
        if (!searchStr.includes(q)) return false;
      }

      if (userRoleFilter !== 'all') {
        const matchRole = userRoleFilter === 'leader'
          ? (u.role === 'team_leader' || u.role === 'supervisor')
          : u.role === userRoleFilter;
        if (!matchRole) return false;
      }

      if (userSektorFilter !== 'all' && (u.sektor || 'Semua') !== userSektorFilter) return false;
      if (userStasiunFilter !== 'all' && (u.stasiun || 'Semua') !== userStasiunFilter) return false;
      if (userStatusFilter !== 'all' && (u.status || 'active') !== userStatusFilter) return false;

      return true;
    });
  }, [usersData, deferredUserSearch, userSearchMap, userRoleFilter, userSektorFilter, userStasiunFilter, userStatusFilter]);

  // Single-pass memoized KPIs
  const kpiStats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let tl = 0;
    let spv = 0;
    let helpdesk = 0;
    let admin = 0;
    const len = usersData.length;
    for (let i = 0; i < len; i++) {
      const u = usersData[i];
      if ((u.status || 'active') === 'active') active++;
      else inactive++;

      if (u.role === 'team_leader') tl++;
      else if (u.role === 'supervisor') spv++;
      else if (u.role === 'helpdesk') helpdesk++;
      else if (u.role === 'admin') admin++;
    }
    return {
      total: len,
      active,
      inactive,
      tl,
      spv,
      leader: tl + spv,
      helpdesk,
      admin
    };
  }, [usersData]);

  // Pagination Users
  const totalPages = Math.ceil(filteredUsers.length / userItemsPerPage) || 1;
  const safePage = Math.min(Math.max(1, userPage), totalPages);
  const startIndex = (safePage - 1) * userItemsPerPage;
  const paginatedUsers = filteredUsers.slice(startIndex, startIndex + userItemsPerPage);

  // Filter Options & Filtered Activity Logs
  const logFilterOptions = useMemo(() => {
    const roleSet = new Map();
    const sektorSet = new Set();
    const moduleSet = new Set();

    (activityLogs || []).forEach((log) => {
      const roleVal = String(log.role || '').trim();
      if (roleVal) {
        roleSet.set(roleVal.toLowerCase(), getRoleBadge(roleVal).label);
      }
      const sektorVal = String(log.sektor || 'Semua').trim() || 'Semua';
      sektorSet.add(sektorVal);
      const modVal = String(log.module || '').trim();
      if (modVal) moduleSet.add(modVal);
    });

    return {
      roles: Array.from(roleSet.entries()).map(([value, label]) => ({ value, label })),
      sektors: Array.from(sektorSet).sort((a, b) => a.localeCompare(b)),
      modules: Array.from(moduleSet).sort((a, b) => a.localeCompare(b))
    };
  }, [activityLogs]);

  const filteredLogs = useMemo(() => {
    const q = deferredLogSearch.trim().toLowerCase();
    return (activityLogs || []).filter((log) => {
      if (selectedLogRoles.length > 0) {
        const rLow = String(log.role || '').trim().toLowerCase();
        if (!selectedLogRoles.includes(rLow)) return false;
      }
      if (selectedLogSektors.length > 0) {
        const sVal = String(log.sektor || 'Semua').trim() || 'Semua';
        if (!selectedLogSektors.includes(sVal)) return false;
      }
      if (selectedLogModules.length > 0) {
        const mVal = String(log.module || '').trim();
        if (!selectedLogModules.includes(mVal)) return false;
      }
      if (q) {
        const haystack = `${log.username || ''} ${log.name || ''} ${log.role || ''} ${log.sektor || ''} ${log.module || ''} ${log.action || ''} ${log.description || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [activityLogs, deferredLogSearch, selectedLogRoles, selectedLogSektors, selectedLogModules]);

  // Activity Log Pagination
  const totalLogPages = Math.ceil(filteredLogs.length / logItemsPerPage) || 1;
  const safeLogPage = Math.min(Math.max(1, logPage), totalLogPages);
  const startLogIndex = (safeLogPage - 1) * logItemsPerPage;
  const paginatedLogs = filteredLogs.slice(startLogIndex, startLogIndex + logItemsPerPage);

  // Jika bukan role admin, blokir tampilan dengan pesan Akses Ditolak
  if (!isSuperAdmin) {
    return (
      <div className="w-full min-h-[60vh] flex flex-col items-center justify-center p-8 text-center bg-white rounded-3xl border border-slate-200/80 mt-4">
        <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-500 mb-4 shadow-sm">
          <Icon name="shield-alert" size={32} />
        </div>
        <h3 className="text-xl font-bold text-slate-800 mb-1">Akses Ditolak</h3>
        <p className="text-sm text-slate-500 max-w-md mb-2 leading-relaxed">
          Halaman Manajemen Pengguna Sistem hanya dapat diakses oleh akun dengan peran <strong className="text-slate-700">Administrator</strong>.
        </p>
        <span className="text-xs text-slate-400">
          Peran akun Anda saat ini: <span className="font-semibold text-slate-600 capitalize">{currentUser?.role || 'Bukan Admin'}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4 sm:space-y-5 animate-fade">
      {/* Toast Notification (Portal ke Body) */}
      {toast && ReactDOM.createPortal(
        <div className={`fixed top-5 right-5 z-[10001] flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl border text-xs sm:text-sm font-semibold transition-all ${toast.type === 'error'
          ? 'bg-rose-50 text-rose-800 border-rose-200'
          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}>
          <Icon
            name={toast.type === 'error' ? 'alert-circle' : 'check-circle-2'}
            size={17}
            className={toast.type === 'error' ? 'text-rose-600 shrink-0' : 'text-emerald-600 shrink-0'}
          />
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 p-1 rounded-lg hover:bg-black/5 text-current"
            aria-label="Tutup notifikasi"
          >
            <Icon name="x" size={14} />
          </button>
        </div>,
        document.body
      )}

      {/* HEADER BANNER */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:p-5 space-y-3 sm:space-y-4">
        {/* JUDUL & DESKRIPSI */}
        <div className="space-y-0.5 sm:space-y-1">
          <h2 className="text-base sm:text-xl font-extrabold text-slate-800 tracking-tight">
            Management User &amp; Hak Akses
          </h2>
          <p className="hidden sm:block text-xs sm:text-sm text-slate-500">
            Kelola data akun pengguna, kredensial password login, hak akses role, pembagian sektor kerja, dan audit log aktivitas.
          </p>
        </div>

        {/* BARIS KONTROL BAWAH: TAB SWITCHER (KIRI) & TOMBOL AKSI (KANAN) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border-t border-slate-100 pt-3 sm:pt-3.5">
          {/* TAB MENU SWITCHER: DAFTAR PENGGUNA & LOG ACTIVITY */}
          <div className="grid grid-cols-2 sm:inline-flex p-1 bg-slate-100/90 rounded-xl border border-slate-200/80 gap-1 w-full sm:w-fit">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setActiveMainTab('users');
              }}
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer outline-none focus:outline-none focus-visible:outline-none focus:ring-0 select-none ${
                activeMainTab === 'users'
                  ? 'bg-white text-blue-600 shadow-2xs border border-slate-200/60'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 border border-transparent'
              }`}
            >
              <Icon name="users" size={14} />
              <span>Pengguna</span>
              <span className={`px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                activeMainTab === 'users' ? 'bg-blue-50 text-blue-600' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {usersData.length}
              </span>
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setActiveMainTab('logs');
              }}
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer outline-none focus:outline-none focus-visible:outline-none focus:ring-0 select-none ${
                activeMainTab === 'logs'
                  ? 'bg-white text-blue-600 shadow-2xs border border-slate-200/60'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 border border-transparent'
              }`}
            >
              <Icon name="history" size={14} />
              <span>Log Activity</span>
              <span className={`px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                activeMainTab === 'logs' ? 'bg-blue-50 text-blue-600' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {totalLogsCount || activityLogs.length}
              </span>
            </button>
          </div>

          {/* TOMBOL AKSI UTAMA */}
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            {activeMainTab === 'users' ? (
              <>
                <button
                  type="button"
                  onClick={fetchUsers}
                  disabled={isLoading}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 min-h-[36px] sm:min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200/80 transition-all cursor-pointer disabled:opacity-50 outline-none focus:outline-none focus:ring-0 whitespace-nowrap"
                  title="Perbarui daftar pengguna terbaru"
                >
                  <Icon name="refresh-cw" size={13} className={isLoading ? 'animate-spin text-blue-600' : 'text-slate-600'} />
                  <span>Muat Ulang</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenCreateModal}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 min-h-[36px] sm:min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 shadow-2xs transition-all cursor-pointer active:scale-95 outline-none focus:outline-none focus:ring-0 whitespace-nowrap"
                >
                  <Icon name="user-plus" size={14} />
                  <span>Tambah Pengguna</span>
                </button>
              </>
            ) : (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <div className="relative w-full sm:w-64 md:w-72">
                  <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => { setLogSearch(e.target.value); setLogPage(1); }}
                    placeholder="Cari pengguna, aksi, deskripsi..."
                    className="w-full pl-8 pr-8 py-1.5 sm:py-2 min-h-[36px] sm:min-h-[38px] bg-slate-50 border border-slate-200 rounded-xl text-[11px] sm:text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none transition-all"
                  />
                  {logSearch && (
                    <button
                      type="button"
                      onClick={() => { setLogSearch(''); setLogPage(1); }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                      aria-label="Bersihkan pencarian log"
                    >
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => fetchActivityLogs(true)}
                  disabled={isLogsLoading}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 sm:py-2 min-h-[36px] sm:min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200/80 transition-all cursor-pointer disabled:opacity-50 outline-none focus:outline-none focus:ring-0 shrink-0 whitespace-nowrap"
                  title="Perbarui log aktivitas terbaru"
                >
                  <Icon name="refresh-cw" size={13} className={isLogsLoading ? 'animate-spin text-blue-600' : 'text-slate-600'} />
                  <span>Muat Ulang Log</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeMainTab === 'users' ? (
        <>
          {/* KARTU KPI INTERAKTIF (1-ROW HORIZONTAL SCROLL ON MOBILE, 4-COL GRID ON DESKTOP) */}
          <div className="flex overflow-x-auto no-scrollbar lg:grid lg:grid-cols-4 gap-2 sm:gap-3.5">
        {/* 1. Total Pengguna */}
        <button
          type="button"
          onClick={() => { setUserRoleFilter('all'); setUserStatusFilter('all'); setUserSektorFilter('all'); setUserStasiunFilter('all'); }}
          className={`shrink-0 lg:shrink min-w-[130px] sm:min-w-[155px] lg:min-w-0 text-left bg-white px-3 py-2.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${userRoleFilter === 'all' && userStatusFilter === 'all' && userSektorFilter === 'all' && userStasiunFilter === 'all'
            ? 'border-blue-500 ring-2 ring-blue-500/15 shadow-sm'
            : 'border-slate-200/80 hover:border-slate-300 shadow-2xs'
            }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">Total User</p>
              <p className="text-lg sm:text-2xl font-extrabold text-slate-800 mt-0.5 sm:mt-1 tabular-nums leading-tight">
                {kpiStats.total}
              </p>
            </div>
            <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <Icon name="users" size={16} />
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-slate-500 mt-2 font-medium">
            Seluruh akun terdaftar di sistem
          </p>
        </button>

        {/* 2. Leader (SPV & Team Leader) */}
        <button
          type="button"
          onClick={() => {
            setUserRoleFilter(userRoleFilter === 'leader' ? 'all' : 'leader');
            setUserPage(1);
          }}
          className={`shrink-0 lg:shrink min-w-[125px] sm:min-w-[150px] lg:min-w-0 text-left bg-white px-3 py-2.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${userRoleFilter === 'leader'
            ? 'border-blue-500 ring-2 ring-blue-500/15 shadow-sm'
            : 'border-slate-200/80 hover:border-slate-300 shadow-2xs'
            }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">Leader</p>
              <p className="text-lg sm:text-2xl font-extrabold text-blue-600 mt-0.5 sm:mt-1 tabular-nums leading-tight">
                {kpiStats.leader}
              </p>
            </div>
            <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <Icon name="user-check" size={16} />
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-slate-500 mt-2 font-medium">
            {kpiStats.spv} SPV • {kpiStats.tl} TL Stasiun
          </p>
        </button>

        {/* 3. Helpdesk & Dispatcher */}
        <button
          type="button"
          onClick={() => {
            setUserRoleFilter(userRoleFilter === 'helpdesk' ? 'all' : 'helpdesk');
            setUserPage(1);
          }}
          className={`shrink-0 lg:shrink min-w-[125px] sm:min-w-[150px] lg:min-w-0 text-left bg-white px-3 py-2.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${userRoleFilter === 'helpdesk'
            ? 'border-amber-500 ring-2 ring-amber-500/15 shadow-sm'
            : 'border-slate-200/80 hover:border-slate-300 shadow-2xs'
            }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">Helpdesk</p>
              <p className="text-lg sm:text-2xl font-extrabold text-amber-600 mt-0.5 sm:mt-1 tabular-nums leading-tight">
                {kpiStats.helpdesk}
              </p>
            </div>
            <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shrink-0">
              <Icon name="headphones" size={16} />
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-slate-500 mt-2 font-medium">
            {kpiStats.helpdesk} Helpdesk • {kpiStats.admin} Super Admin
          </p>
        </button>

        {/* 4. Pengguna Aktif */}
        <button
          type="button"
          onClick={() => {
            setUserStatusFilter(userStatusFilter === 'active' ? 'all' : 'active');
            setUserPage(1);
          }}
          className={`shrink-0 lg:shrink min-w-[125px] sm:min-w-[150px] lg:min-w-0 text-left bg-white px-3 py-2.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${userStatusFilter === 'active'
            ? 'border-emerald-500 ring-2 ring-emerald-500/15 shadow-sm'
            : 'border-slate-200/80 hover:border-slate-300 shadow-2xs'
            }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">Aktif</p>
              <p className="text-lg sm:text-2xl font-extrabold text-emerald-600 mt-0.5 sm:mt-1 tabular-nums leading-tight">
                {kpiStats.active}
              </p>
            </div>
            <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
              <Icon name="check-circle-2" size={16} />
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-emerald-700 mt-2 font-bold">
            {kpiStats.inactive > 0 ? `${kpiStats.inactive} user non-aktif` : '100% akun aktif dapat login'}
          </p>
        </button>
      </div>

      {/* FILTER & PENCARIAN TOOLBAR */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 sm:gap-2.5">
          {/* Input Pencarian */}
          <div className="relative flex-1 min-w-[200px] w-full xl:w-auto">
            <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => { setUserSearch(e.target.value); setUserPage(1); }}
              placeholder="Cari nama, username, stasiun, atau sektor..."
              className="w-full pl-8 pr-8 py-2 min-h-[36px] sm:min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none transition-all"
            />
            {userSearch && (
              <button
                type="button"
                onClick={() => setUserSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-md"
                aria-label="Bersihkan pencarian"
              >
                <Icon name="x" size={14} />
              </button>
            )}
          </div>

          {/* Dropdown Filters */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-1.5 sm:gap-2.5 w-full xl:w-auto">
            {/* Filter Role */}
            <select
              value={userRoleFilter}
              onChange={(e) => { setUserRoleFilter(e.target.value); setUserPage(1); }}
              aria-label="Filter berdasarkan Role"
              className="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 sm:py-2.5 h-9 sm:h-auto sm:min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-[11px] sm:text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer sm:max-w-[170px]"
            >
              <option value="all">Semua Role</option>
              <option value="leader">Leader (SPV & TL)</option>
              <option value="admin">Admin</option>
              <option value="supervisor">Supervisor</option>
              <option value="team_leader">Team Leader</option>
              <option value="helpdesk">Helpdesk</option>
            </select>

            {/* Filter Sektor */}
            <select
              value={userSektorFilter}
              onChange={(e) => { setUserSektorFilter(e.target.value); setUserPage(1); }}
              aria-label="Filter berdasarkan Sektor"
              className="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 sm:py-2.5 h-9 sm:h-auto sm:min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-[11px] sm:text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer sm:max-w-[160px]"
            >
              <option value="all">Semua Sektor</option>
              {SEKTOR_OPTIONS.map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>

            {/* Filter Stasiun */}
            <select
              value={userStasiunFilter}
              onChange={(e) => { setUserStasiunFilter(e.target.value); setUserPage(1); }}
              aria-label="Filter berdasarkan Stasiun"
              className="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 sm:py-2.5 h-9 sm:h-auto sm:min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-[11px] sm:text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer sm:max-w-[190px]"
            >
              <option value="all">Semua Stasiun</option>
              {STASIUN_LIST.map(st => (
                <option key={st} value={st}>{st === 'Semua' ? 'Stasiun: Semua' : st}</option>
              ))}
            </select>

            {/* Filter Status */}
            <select
              value={userStatusFilter}
              onChange={(e) => { setUserStatusFilter(e.target.value); setUserPage(1); }}
              aria-label="Filter berdasarkan Status"
              className="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 sm:py-2.5 h-9 sm:h-auto sm:min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-[11px] sm:text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer sm:max-w-[150px]"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Non-Aktif</option>
            </select>
          </div>
        </div>

        {/* Info Filter & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Menampilkan <strong className="text-slate-800">{filteredUsers.length}</strong> dari{' '}
              <strong className="text-slate-800">{usersData.length}</strong> pengguna
            </span>
            {userRoleFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                <span>Role: {getRoleBadge(userRoleFilter).label}</span>
                <button type="button" onClick={() => setUserRoleFilter('all')} className="hover:text-blue-900" aria-label="Hapus filter role">
                  <Icon name="x" size={12} />
                </button>
              </span>
            )}
            {userSektorFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span>Sektor: {userSektorFilter}</span>
                <button type="button" onClick={() => setUserSektorFilter('all')} className="hover:text-emerald-900" aria-label="Hapus filter sektor">
                  <Icon name="x" size={12} />
                </button>
              </span>
            )}
            {userStasiunFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                <span>Stasiun: {userStasiunFilter}</span>
                <button type="button" onClick={() => setUserStasiunFilter('all')} className="hover:text-purple-900" aria-label="Hapus filter stasiun">
                  <Icon name="x" size={12} />
                </button>
              </span>
            )}
            {userStatusFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                <span>Status: {userStatusFilter === 'active' ? 'Aktif' : 'Non-Aktif'}</span>
                <button type="button" onClick={() => setUserStatusFilter('all')} className="hover:text-slate-900" aria-label="Hapus filter status">
                  <Icon name="x" size={12} />
                </button>
              </span>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
            >
              <Icon name="rotate-ccw" size={13} />
              <span>Reset Semua Filter</span>
            </button>
          )}
        </div>
      </div>

      {/* TABLE VIEW (DESKTOP) & CARD LIST (MOBILE) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {/* Mobile Card List (< sm) */}
        <div className="sm:hidden p-2.5 space-y-2.5 bg-slate-50/50">
          {isLoading ? (
            <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <Icon name="refresh-cw" size={24} className="animate-spin mx-auto mb-2 text-blue-600" />
              <span className="text-xs">Memuat data pengguna...</span>
            </div>
          ) : paginatedUsers.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <Icon name="users" size={28} className="mx-auto mb-2 text-slate-300" />
              <p className="font-semibold text-xs text-slate-600">Tidak ada pengguna ditemukan</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Coba ubah kata kunci pencarian atau filter.</p>
            </div>
          ) : (
            paginatedUsers.map((user) => {
              const uid = user.id;
              const isPasswordRevealed = revealedPasswords[uid];
              const isActive = (user.status || 'active') === 'active';
              const roleBadge = getRoleBadge(user.role);

              return (
                <div key={uid} className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs space-y-2">
                  {/* Baris Atas: Avatar + Nama + Username + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 font-extrabold text-xs flex items-center justify-center shrink-0 border border-blue-200">
                        {(user.name || user.username || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-800 text-xs leading-snug truncate">
                          {user.name || '-'}
                        </div>
                        <div className="text-[10.5px] text-slate-400 font-mono truncate">@{user.username}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleUserStatus(user)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer shrink-0 ${isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                      <span>{isActive ? 'Aktif' : 'Non-Aktif'}</span>
                    </button>
                  </div>

                  {/* Role, Sektor & Stasiun */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-slate-100 text-[10.5px]">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${roleBadge.className}`}>
                      <Icon name={user.role === 'admin' ? 'shield-check' : user.role === 'supervisor' ? 'shield' : user.role === 'helpdesk' ? 'headphones' : 'user'} size={10} className="shrink-0" />
                      <span>{roleBadge.label}</span>
                    </span>
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${getSektorBadge(user.sektor)}`}>
                      {user.sektor || 'Semua'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                      <Icon name="map-pin" size={10} className="text-slate-400 shrink-0" />
                      <span>{user.stasiun || 'Semua'}</span>
                    </span>
                  </div>

                  {/* Baris Bawah: Password + Aksi */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                    <div className="flex items-center gap-1 font-mono text-slate-600 bg-slate-50 px-2 py-1 rounded-lg border border-slate-200 text-[11px]">
                      <span className="font-semibold tracking-wider">
                        {isPasswordRevealed ? (user.password || '-') : '••••••••'}
                      </span>
                      {user.password && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleRevealPassword(uid)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            title={isPasswordRevealed ? "Sembunyikan password" : "Lihat password"}
                          >
                            <Icon name={isPasswordRevealed ? "eye-off" : "eye"} size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyPassword(user.password, uid)}
                            className="p-0.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                            title="Salin password"
                          >
                            <Icon name={copiedId === uid ? "check" : "copy"} size={12} className={copiedId === uid ? "text-emerald-600" : ""} />
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditUser(user)}
                        className="h-7 px-2.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Icon name="edit" size={12} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(user)}
                        className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                        title="Hapus Pengguna"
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

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-bold uppercase text-slate-500 tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Pengguna</th>
                <th className="py-3.5 px-4">Role & Hak Akses</th>
                <th className="py-3.5 px-4">Sektor</th>
                <th className="py-3.5 px-4">Penugasan Stasiun</th>
                <th className="py-3.5 px-4">Password</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="refresh-cw" size={24} className="animate-spin mx-auto mb-2 text-blue-600" />
                    <span>Memuat data pengguna...</span>
                  </td>
                </tr>
              ) : paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="users" size={28} className="mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold text-slate-600">Tidak ada pengguna ditemukan</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Coba ubah kata kunci pencarian atau filter.</p>
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => {
                  const uid = user.id;
                  const isPasswordRevealed = revealedPasswords[uid];
                  const isActive = (user.status || 'active') === 'active';
                  const roleBadge = getRoleBadge(user.role);

                  return (
                    <tr key={uid} className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. Pengguna */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 font-extrabold text-sm flex items-center justify-center shrink-0 border border-blue-200">
                            {(user.name || user.username || '?').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-800 leading-snug truncate" title={user.name}>
                              {user.name || '-'}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">@{user.username}</div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Role & Hak Akses */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${roleBadge.className}`}>
                          <Icon name={user.role === 'admin' ? 'shield-check' : user.role === 'supervisor' ? 'shield' : user.role === 'helpdesk' ? 'headphones' : 'user'} size={12} className="shrink-0" />
                          <span className="whitespace-nowrap">{roleBadge.label}</span>
                        </span>
                      </td>

                      {/* 3. Sektor */}
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSektorBadge(user.sektor)}`}>
                          {user.sektor || 'Semua'}
                        </span>
                      </td>

                      {/* 4. Stasiun */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                          <Icon name="map-pin" size={13} className="text-slate-400 shrink-0" />
                          <span>{user.stasiun || 'Semua'}</span>
                        </div>
                      </td>

                      {/* 5. Password */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 font-mono text-slate-600 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 w-fit">
                          <span className="font-semibold text-xs tracking-wider">
                            {isPasswordRevealed ? (user.password || '-') : '••••••••'}
                          </span>
                          {user.password && (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleRevealPassword(uid)}
                                className="p-1 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
                                title={isPasswordRevealed ? "Sembunyikan password" : "Lihat password"}
                              >
                                <Icon name={isPasswordRevealed ? "eye-off" : "eye"} size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyPassword(user.password, uid)}
                                className="p-1 text-slate-400 hover:text-blue-600 rounded transition-colors cursor-pointer"
                                title="Salin password"
                              >
                                <Icon name={copiedId === uid ? "check" : "copy"} size={13} className={copiedId === uid ? "text-emerald-600" : ""} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>

                      {/* 6. Status Toggle */}
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleUserStatus(user)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer transition-all ${isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                            }`}
                          title="Klik untuk mengubah status aktif / non-aktif"
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                          <span>{isActive ? 'Aktif' : 'Non-Aktif'}</span>
                        </button>
                      </td>

                      {/* 7. Aksi */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditUser(user)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="Edit Data Pengguna"
                          >
                            <Icon name="edit" size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(user)}
                            className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Hapus Pengguna"
                          >
                            <Icon name="trash-2" size={14} />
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

        {/* PAGINATION FOOTER */}
        {totalPages > 1 && (
          <div className="px-3.5 py-2.5 bg-slate-50/80 border-t border-slate-200/80 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              <strong className="text-slate-700">{paginatedUsers.length}</strong> dari{' '}
              <strong className="text-slate-700">{filteredUsers.length}</strong> pengguna
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setUserPage(p => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-white disabled:opacity-40 cursor-pointer"
                aria-label="Halaman sebelumnya"
              >
                <Icon name="chevron-left" size={14} />
              </button>
              <span className="font-bold px-2 text-slate-700">Halaman {safePage} dari {totalPages}</span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setUserPage(p => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-white disabled:opacity-40 cursor-pointer"
                aria-label="Halaman berikutnya"
              >
                <Icon name="chevron-right" size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  ) : (
    <>
      {/* TABLE VIEW ACTIVITY LOGS (DESKTOP) & CARD LIST (MOBILE) */}
      <div ref={logTableHeaderRef} className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-visible">
        {/* Mobile Log Filter Strip (< sm) */}
        <div className="sm:hidden px-3 py-2.5 border-b border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(selectedLogRoles.length > 0 || selectedLogSektors.length > 0 || selectedLogModules.length > 0 || logSearch) && (
            <button
              type="button"
              onClick={() => {
                setSelectedLogRoles([]);
                setSelectedLogSektors([]);
                setSelectedLogModules([]);
                setLogSearch('');
                setLogPage(1);
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 text-[10.5px] font-bold shrink-0 whitespace-nowrap cursor-pointer"
            >
              Reset Filter
            </button>
          )}
          <span className="text-[10.5px] text-slate-500 font-medium whitespace-nowrap">
            Menampilkan <strong className="text-slate-700">{filteredLogs.length}</strong> log
          </span>
        </div>

        {/* Mobile Log Card List (< sm) */}
        <div className="sm:hidden p-2.5 space-y-2 bg-slate-50/50">
          {isLogsLoading ? (
            <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <Icon name="refresh-cw" size={24} className="animate-spin mx-auto mb-2 text-blue-600" />
              <span className="text-xs">Memuat data log aktivitas...</span>
            </div>
          ) : paginatedLogs.length === 0 ? (
            <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <Icon name="history" size={28} className="mx-auto mb-2 text-slate-300" />
              <p className="font-semibold text-xs text-slate-600">Tidak ada log aktivitas ditemukan</p>
            </div>
          ) : (
            paginatedLogs.map((log) => {
              const timeInfo = formatLogTime(log.created_at);
              const actionBadge = getLogActionBadge(log.action);
              const roleBadge = getRoleBadge(log.role);
              const hasMetadata = Boolean(
                log.metadata &&
                (typeof log.metadata === 'object'
                  ? Object.keys(log.metadata).length > 0
                  : String(log.metadata).trim().length > 0)
              );

              return (
                <div key={log.id} className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-800">{timeInfo.formatted}</div>
                      {timeInfo.relative && (
                        <div className="text-[10px] text-slate-400">{timeInfo.relative}</div>
                      )}
                    </div>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${actionBadge.className}`}>
                      {actionBadge.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap text-[10.5px]">
                    <span className="font-mono font-bold text-slate-700">@{log.username || 'system'}</span>
                    <span className={`px-1.5 py-0 rounded text-[9.5px] font-bold border ${roleBadge.className}`}>{roleBadge.label}</span>
                    {log.module && (
                      <span className="px-1.5 py-0 rounded bg-slate-100 text-slate-600 font-semibold text-[9.5px]">{log.module}</span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-600 leading-snug break-words">
                    {log.description || '-'}
                  </p>

                  {hasMetadata && (
                    <div className="pt-1.5 border-t border-slate-100 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setSelectedLogModal(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-600 text-[10.5px] font-bold cursor-pointer"
                      >
                        <Icon name="code" size={11} />
                        <span>Detail JSON</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="hidden sm:block overflow-x-auto overflow-y-visible">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-bold uppercase text-slate-500 tracking-wider">
              <tr>
                <th className="py-3.5 px-4 min-w-[160px]">Waktu & Tanggal</th>
                <th className="py-3.5 px-4 min-w-[130px] max-w-[150px]">Pengguna</th>

                {/* HEADER FILTER: ROLE & SEKTOR */}
                <th className="py-3.5 px-4 min-w-[135px] text-center whitespace-nowrap relative">
                  <button
                    type="button"
                    onClick={() => setOpenLogDropdown(prev => prev === 'roleSektor' ? null : 'roleSektor')}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg transition-colors cursor-pointer uppercase ${
                      (selectedLogRoles.length > 0 || selectedLogSektors.length > 0)
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : 'hover:bg-slate-200/60 text-slate-600'
                    }`}
                  >
                    <span>Role &amp; Sektor</span>
                    {(selectedLogRoles.length + selectedLogSektors.length) > 0 && (
                      <span className="px-1.5 py-0 rounded-full bg-blue-600 text-white text-[9.5px] font-extrabold leading-tight">
                        {selectedLogRoles.length + selectedLogSektors.length}
                      </span>
                    )}
                    <Icon name="chevron-down" size={12} className={`transition-transform ${openLogDropdown === 'roleSektor' ? 'rotate-180' : ''}`} />
                  </button>

                  {openLogDropdown === 'roleSektor' && (
                    <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-60 bg-white rounded-xl shadow-xl border border-slate-200 z-50 text-left normal-case font-normal overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700">Filter Role &amp; Sektor</span>
                        {(selectedLogRoles.length > 0 || selectedLogSektors.length > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLogRoles([]);
                              setSelectedLogSektors([]);
                              setLogPage(1);
                            }}
                            className="text-[10.5px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>

                      <div className="max-h-72 overflow-y-auto custom-scrollbar p-2 space-y-2.5">
                        <div>
                          <div className="px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Role</div>
                          <div className="space-y-0.5">
                            {logFilterOptions.roles.map((r) => {
                              const checked = selectedLogRoles.includes(r.value);
                              return (
                                <label
                                  key={r.value}
                                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-xs text-slate-700 font-medium"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setSelectedLogRoles(prev =>
                                        checked ? prev.filter(v => v !== r.value) : [...prev, r.value]
                                      );
                                      setLogPage(1);
                                    }}
                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  />
                                  <span className="truncate">{r.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div className="border-t border-slate-100 pt-2">
                          <div className="px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Sektor</div>
                          <div className="space-y-0.5">
                            {logFilterOptions.sektors.map((sek) => {
                              const checked = selectedLogSektors.includes(sek);
                              return (
                                <label
                                  key={sek}
                                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-xs text-slate-700 font-medium"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setSelectedLogSektors(prev =>
                                        checked ? prev.filter(v => v !== sek) : [...prev, sek]
                                      );
                                      setLogPage(1);
                                    }}
                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  />
                                  <span className="truncate">{sek}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </th>

                {/* HEADER FILTER: MODUL */}
                <th className="py-3.5 px-4 min-w-[135px] whitespace-nowrap relative">
                  <button
                    type="button"
                    onClick={() => setOpenLogDropdown(prev => prev === 'modul' ? null : 'modul')}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg transition-colors cursor-pointer uppercase ${
                      selectedLogModules.length > 0
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : 'hover:bg-slate-200/60 text-slate-600'
                    }`}
                  >
                    <span>Modul</span>
                    {selectedLogModules.length > 0 && (
                      <span className="px-1.5 py-0 rounded-full bg-blue-600 text-white text-[9.5px] font-extrabold leading-tight">
                        {selectedLogModules.length}
                      </span>
                    )}
                    <Icon name="chevron-down" size={12} className={`transition-transform ${openLogDropdown === 'modul' ? 'rotate-180' : ''}`} />
                  </button>

                  {openLogDropdown === 'modul' && (
                    <div className="absolute left-0 top-full mt-1.5 w-60 bg-white rounded-xl shadow-xl border border-slate-200 z-50 text-left normal-case font-normal overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700">Filter Modul</span>
                        {selectedLogModules.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLogModules([]);
                              setLogPage(1);
                            }}
                            className="text-[10.5px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>

                      <div className="max-h-64 overflow-y-auto custom-scrollbar p-2 space-y-0.5">
                        {logFilterOptions.modules.map((mod) => {
                          const checked = selectedLogModules.includes(mod);
                          return (
                            <label
                              key={mod}
                              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-xs text-slate-700 font-medium"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setSelectedLogModules(prev =>
                                    checked ? prev.filter(v => v !== mod) : [...prev, mod]
                                  );
                                  setLogPage(1);
                                }}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                              />
                              <span className="truncate">{mod}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </th>

                <th className="py-3.5 px-4">Aksi</th>
                <th className="py-3.5 px-4 min-w-[260px]">Deskripsi Aktivitas</th>
                <th className="py-3.5 px-4 text-right min-w-[100px]">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLogsLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="refresh-cw" size={24} className="animate-spin mx-auto mb-2 text-blue-600" />
                    <span>Memuat data log aktivitas...</span>
                  </td>
                </tr>
              ) : paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Icon name="history" size={28} className="mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold text-slate-600">Tidak ada log aktivitas ditemukan</p>
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const timeInfo = formatLogTime(log.created_at);
                  const actionBadge = getLogActionBadge(log.action);
                  const roleBadge = getRoleBadge(log.role);
                  const hasMetadata = Boolean(
                    log.metadata &&
                    (typeof log.metadata === 'object'
                      ? Object.keys(log.metadata).length > 0
                      : String(log.metadata).trim().length > 0)
                  );

                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      {/* 1. Waktu & Tanggal */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="space-y-1">
                          <div className="font-bold text-slate-800 whitespace-nowrap">
                            {timeInfo.formatted}
                          </div>
                          {timeInfo.relative && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                              <Icon name="clock" size={10} />
                              <span>{timeInfo.relative}</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 2. Pengguna */}
                      <td className="py-3.5 px-4 align-top min-w-[130px] max-w-[150px]">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 leading-snug truncate" title={log.user_name}>
                            {log.user_name || log.username || 'Sistem'}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            @{log.username || 'sistem'}
                          </div>
                        </div>
                      </td>

                      {/* 3. Role & Sektor */}
                      <td className="py-3.5 px-4 align-top min-w-[120px] whitespace-nowrap text-center">
                        <div className="flex flex-col gap-1 items-center justify-center">
                          <span className={`inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${roleBadge.className}`}>
                            <span className="whitespace-nowrap">{roleBadge.label}</span>
                          </span>
                          <span className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${getSektorBadge(log.sektor)}`}>
                            {log.sektor || 'Semua'}
                          </span>
                        </div>
                      </td>

                      {/* 4. Modul */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${getLogModuleBadge(log.module)}`}>
                          {log.module || 'Umum'}
                        </span>
                      </td>

                      {/* 5. Aksi */}
                      <td className="py-3.5 px-4 align-top">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${actionBadge.className}`}>
                          <Icon name={actionBadge.icon} size={11} />
                          <span>{actionBadge.label}</span>
                        </span>
                      </td>

                      {/* 6. Deskripsi Aktivitas */}
                      <td className="py-3.5 px-4 align-top">
                        <p className="text-slate-800 font-medium leading-relaxed">
                          {log.description || '-'}
                        </p>
                      </td>

                      {/* 7. Detail Button */}
                      <td className="py-3.5 px-4 align-top text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLogModal(log);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95 ${
                            hasMetadata
                              ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200/80'
                          }`}
                          title="Klik untuk membuka pop-up detail data perubahan"
                        >
                          <Icon name="file-text" size={13} className={hasMetadata ? 'text-blue-600' : 'text-slate-500'} />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION FOOTER LOGS */}
        {(totalLogPages > 1 || (totalLogsCount > activityLogs.length)) && (
          <div className="p-3.5 bg-slate-50/80 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Menampilkan <strong className="text-slate-700">{paginatedLogs.length}</strong> dari{' '}
                <strong className="text-slate-700">{totalLogsCount || activityLogs.length}</strong> catatan aktivitas
                {totalLogsCount > activityLogs.length && (
                  <span className="text-slate-400"> (dimuat {activityLogs.length})</span>
                )}
              </span>
              {totalLogsCount > activityLogs.length && (
                <button
                  type="button"
                  onClick={handleLoadMoreLogs}
                  disabled={isLogsLoading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer disabled:opacity-50"
                  title="Muat 200 data log berikutnya dari server"
                >
                  <Icon name="download" size={12} className={isLogsLoading ? 'animate-spin' : ''} />
                  <span>Muat Lebih Banyak ({totalLogsCount - activityLogs.length} tersisa)</span>
                </button>
              )}
            </div>
            {totalLogPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeLogPage <= 1}
                  onClick={() => setLogPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-white disabled:opacity-40 cursor-pointer"
                  aria-label="Halaman sebelumnya"
                >
                  <Icon name="chevron-left" size={14} />
                </button>
                <span className="font-bold px-2 text-slate-700">Halaman {safeLogPage} dari {totalLogPages}</span>
                <button
                  type="button"
                  disabled={safeLogPage >= totalLogPages}
                  onClick={() => setLogPage(p => Math.min(totalLogPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-white disabled:opacity-40 cursor-pointer"
                  aria-label="Halaman berikutnya"
                >
                  <Icon name="chevron-right" size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL POP UP DETAIL LOG & TAMPILAN FILE CODE JSON */}
      <MobileBottomSheet
        isOpen={!!selectedLogModal}
        onClose={() => setSelectedLogModal(null)}
        maxWidthClass="max-w-2xl"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10000]"
      >
        {selectedLogModal && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 bg-slate-50/90 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Icon name="file-code-2" size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm sm:text-base leading-snug">
                    Detail Log Aktivitas & Data Perubahan
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    ID: {selectedLogModal.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLogModal(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                aria-label="Tutup modal"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Ringkasan Meta Info Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50/90 p-3.5 rounded-xl border border-slate-200/80 text-xs">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Waktu WIB</span>
                  <span className="font-semibold text-slate-800 mt-0.5 block">{formatLogTime(selectedLogModal.created_at).formatted}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Aktor / Pengguna</span>
                  <span className="font-semibold text-slate-800 mt-0.5 block truncate" title={selectedLogModal.user_name}>
                    {selectedLogModal.user_name || selectedLogModal.username}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">@{selectedLogModal.username}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Modul</span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border mt-1 ${getLogModuleBadge(selectedLogModal.module)}`}>
                    {selectedLogModal.module || '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Aksi</span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border mt-1 ${getLogActionBadge(selectedLogModal.action).className}`}>
                    <Icon name={getLogActionBadge(selectedLogModal.action).icon} size={10} />
                    <span>{getLogActionBadge(selectedLogModal.action).label}</span>
                  </span>
                </div>
              </div>

              {/* Deskripsi Aktivitas Box */}
              <div className="p-3 bg-blue-50/60 border border-blue-100 rounded-xl">
                <div className="text-[11px] font-bold text-blue-900 mb-1 flex items-center gap-1.5">
                  <Icon name="message-square" size={13} className="text-blue-600" />
                  <span>Deskripsi Aktivitas:</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed font-medium">
                  {selectedLogModal.description || '-'}
                </p>
              </div>

              {/* TAMPILAN FILE CODE JSON */}
              <div className="rounded-xl overflow-hidden border border-slate-800 shadow-md bg-[#0f172a]">
                {/* Top Bar Window like Code Editor */}
                <div className="px-4 py-2.5 bg-[#1e293b] flex items-center border-b border-slate-800">
                  {/* Left: macOS dots & filename */}
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#f43f5e]"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]"></span>
                    </div>
                    <span className="text-slate-400 text-xs font-mono pl-2 flex items-center gap-1.5">
                      <Icon name="file-code" size={13} className="text-sky-400" />
                      <span>changes.json</span>
                    </span>
                  </div>
                </div>

                {/* Code Editor Body with Line Numbers & Colors */}
                <div className="p-4 font-mono text-xs overflow-x-auto max-h-[300px] overflow-y-auto leading-relaxed text-slate-200">
                  {renderJsonCodeView(
                    selectedLogModal.metadata &&
                    (typeof selectedLogModal.metadata === 'object'
                      ? Object.keys(selectedLogModal.metadata).length > 0
                      : String(selectedLogModal.metadata).trim().length > 0)
                      ? selectedLogModal.metadata
                      : {
                          status: "Tidak ada metadata perubahan langsung",
                          action: selectedLogModal.action,
                          module: selectedLogModal.module,
                          actor: selectedLogModal.username,
                          timestamp: selectedLogModal.created_at
                        }
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedLogModal(null)}
                className="w-full sm:w-auto px-4 py-2 bg-slate-900 sm:bg-slate-200 hover:bg-slate-800 sm:hover:bg-slate-300 text-white sm:text-slate-700 rounded-xl font-bold text-xs cursor-pointer transition-all"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </MobileBottomSheet>
    </>
  )}

      {/* MODAL FORM TAMBAH / EDIT USER */}
      <MobileBottomSheet
        isOpen={showUserForm}
        onClose={() => setShowUserForm(false)}
        maxWidthClass="max-w-lg"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10000]"
      >
        {showUserForm && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 bg-slate-50/90 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Icon name="shield-check" size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm sm:text-base leading-snug">
                    {editingUserId ? `Edit Pengguna: @${userForm.username}` : 'Tambah Pengguna Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {editingUserId ? 'Perbarui data akun dan hak akses pengguna' : 'Daftarkan akun baru ke dalam sistem'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowUserForm(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                aria-label="Tutup modal"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); handleSaveUser(); }} className="p-5 space-y-4">
              {/* Nama Lengkap */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  placeholder="Contoh: Setyo Ali"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 font-medium transition-all"
                  required
                />
              </div>

              {/* Username & Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={userForm.username}
                    onChange={(e) => setUserForm({ ...userForm, username: e.target.value.toLowerCase().replace(/\s+/g, '') })}
                    placeholder="tl_setyo"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                    required
                  />
                  <p className="text-[10px] text-slate-400 mt-1">Huruf kecil tanpa spasi.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Password {!editingUserId && <span className="text-rose-500">*</span>}
                  </label>
                  <div className="relative">
                    <input
                      type={showUserPassword ? "text" : "password"}
                      value={userForm.password}
                      onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                      placeholder={editingUserId ? "Kosongkan bila tetap" : "Password login"}
                      className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                      required={!editingUserId}
                    />
                    <button
                      type="button"
                      onClick={() => setShowUserPassword(!showUserPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 cursor-pointer"
                      title={showUserPassword ? "Sembunyikan password" : "Tampilkan password"}
                    >
                      <Icon name={showUserPassword ? "eye-off" : "eye"} size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Role & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Role & Hak Akses <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={userForm.role}
                    onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-all"
                  >
                    {ROLE_OPTIONS.map(r => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Status Akun <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={userForm.status}
                    onChange={(e) => setUserForm({ ...userForm, status: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-all"
                  >
                    <option value="active">Aktif (Dapat Login)</option>
                    <option value="inactive">Non-Aktif (Dibekukan)</option>
                  </select>
                </div>
              </div>

              {/* Sektor & Stasiun */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Wilayah Sektor <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={userForm.sektor}
                    onChange={(e) => setUserForm({ ...userForm, sektor: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-all"
                  >
                    {SEKTOR_OPTIONS.map(s => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Penugasan Stasiun <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={userForm.stasiun}
                    onChange={(e) => setUserForm({ ...userForm, stasiun: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-all"
                  >
                    {STASIUN_LIST.map(st => (
                      <option key={st} value={st}>{st === 'Semua' ? 'Semua Stasiun' : st}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowUserForm(false)}
                  className="px-4 py-2.5 text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl font-bold text-xs sm:text-sm cursor-pointer transition-all"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer shadow-sm hover:shadow active:scale-95 transition-all disabled:opacity-50"
                >
                  {isSubmitting && <Icon name="refresh-cw" size={14} className="animate-spin" />}
                  <span>{editingUserId ? 'Simpan Perubahan' : 'Daftarkan Pengguna'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </MobileBottomSheet>

      {/* CONFIRM DELETE MODAL */}
      <MobileBottomSheet
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null })}
        maxWidthClass="max-w-sm"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[10010]"
      >
        {confirmModal.isOpen && (
          <div className="p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <Icon name="trash-2" size={22} />
            </div>
            <h3 className="font-bold text-slate-800 text-base mb-1">{confirmModal.title}</h3>
            <p className="text-xs text-slate-500 mb-5">{confirmModal.message}</p>
            <div className="flex gap-2 justify-center">
              <button
                type="button"
                onClick={() => setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null })}
                className="flex-1 sm:flex-initial px-4 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs cursor-pointer transition-all"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className="flex-1 sm:flex-initial px-4 py-2.5 sm:py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs cursor-pointer shadow-2xs hover:shadow transition-all"
              >
                Hapus
              </button>
            </div>
          </div>
        )}
      </MobileBottomSheet>
    </div>
  );
}
