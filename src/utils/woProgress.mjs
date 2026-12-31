const norm = value => String(value ?? '').trim().toUpperCase();
const activeStatuses = new Set(['DISPATCHED', 'ON PROGRESS']);
const completedStatuses = new Set(['DONE', 'CLOSED', 'SELESAI', 'CLOSE']);

export function indexProgressWorkOrders(rows = []) {
  const byId = new Map();
  const byCustomer = new Map();
  for (const row of rows || []) {
    if (row.id == null) continue;
    byId.set(String(row.id), row);
    const key = norm(row.id_pelanggan || row.idPelanggan);
    if (!byCustomer.has(key)) byCustomer.set(key, []);
    byCustomer.get(key).push(row);
  }
  return { byId, byCustomer };
}

export function getCustomerProgress(customer, index) {
  const customerId = norm(customer.idPelanggan || customer.id_pelanggan);
  const customerStatus = norm(customer.aktivasi || customer.status_aktivasi || customer.statusAktivasi);
  if (['DISMANTLED', 'DISMANTLE'].includes(customerStatus)) return { state: 'completed' };
  const expectedType = ['READY TO DISMANTLE', 'DISMANTLING'].includes(customerStatus) ? 'DISMANTLE' : 'VISIT';
  let wo;
  if (customer.activeWo?.id != null) {
    wo = index.byId.get(String(customer.activeWo.id));
    if (!wo) return { state: 'unavailable' };
    if (norm(wo.id_pelanggan || wo.idPelanggan) !== customerId) return { state: 'invalid' };
    if (norm(wo.tipe_wo || wo.tipeWo || wo.tipe) !== expectedType) return { state: 'none' };
  } else {
    const candidates = (index.byCustomer.get(customerId) || []).filter(row =>
      norm(row.tipe_wo || row.tipeWo || row.tipe) === expectedType &&
      activeStatuses.has(norm(row.status_wo || row.statusWo || row.status)));
    if (candidates.length > 1) return { state: 'ambiguous' };
    wo = candidates[0];
  }
  if (!wo) return { state: 'none' };
  const status = norm(wo.status_wo || wo.statusWo || wo.status);
  if (completedStatuses.has(status)) return { state: 'completed' };
  if (!activeStatuses.has(status)) return { state: 'none' };
  const at = wo.last_progress_at;
  const type = wo.last_progress_type;
  if (!at && !type) return { state: 'none' };
  const expectedMarker = expectedType === 'DISMANTLE' ? 'update_dismantle' : 'update_visit';
  if (!at || type !== expectedMarker || !Number.isFinite(Date.parse(at))) return { state: 'invalid' };
  const rawText = String(wo.tindakan || '').trim();
  const schedule = rawText.match(/\s*\(Jadwal Ulang:\s*(\d{2}\/\d{2}\/\d{4})\s*\)\s*$/i);
  let reschedule = '';
  if (schedule) {
    const [d, m, y] = schedule[1].split('/').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) reschedule = schedule[1];
  }
  let photo = '';
  try {
    const url = new URL(String(wo.foto_evidence || ''));
    if (['https:', 'http:'].includes(url.protocol)) photo = url.href;
  } catch { /* No navigable evidence URL. */ }
  return {
    state: 'progress', dispatchId: wo.id,
    text: reschedule ? rawText.slice(0, schedule.index).trim() : rawText,
    reschedule, photo, at,
    timeLabel: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(at)) + ' WIB',
  };
}
