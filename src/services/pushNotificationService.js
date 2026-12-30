import { SUPABASE_URL, SUPABASE_KEY } from '../supabaseClient';

function getStoredDispatcherName() {
  try {
    const raw = localStorage.getItem('otas_user');
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return String(parsed?.name || parsed?.username || '').replace(/^@+/, '').trim();
  } catch {
    return '';
  }
}

/**
 * Mengirim push notification ke APK OpsTracker Mobile melalui Supabase Edge Function `send-dispatch-push`.
 */
export function sendDispatchPushNotification({
  targetUsername,
  tipeWo = 'WO',
  idPelanggan = '',
  namaPelanggan = '',
  alamat = '',
  stasiun = '',
  assignedBy = ''
} = {}) {
  const cleanTarget = String(targetUsername || '').replace(/^@+/, '').trim().toLowerCase();
  if (!cleanTarget) return;

  const resolvedAssignedBy = String(assignedBy || getStoredDispatcherName() || '').replace(/^@+/, '').trim();

  fetch(`${SUPABASE_URL}/functions/v1/send-dispatch-push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`
    },
    body: JSON.stringify({
      username: cleanTarget,
      tipe_wo: String(tipeWo || 'WO').toUpperCase(),
      id_pelanggan: String(idPelanggan || '').trim(),
      nama_pelanggan: String(namaPelanggan || '').trim(),
      alamat: String(alamat || '').trim(),
      stasiun: String(stasiun || '').trim(),
      assigned_by: resolvedAssignedBy
    })
  }).catch((err) => {
    console.warn('[Push] Gagal memicu send-dispatch-push:', err);
  });
}
