import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexProgressWorkOrders, getCustomerProgress } from '../src/utils/woProgress.mjs';
const customer = { idPelanggan: 'TEST', aktivasi: 'Ready To Dismantle' };
const base = { id: 1, id_pelanggan: 'TEST', tipe_wo: 'DISMANTLE', status_wo: 'ON PROGRESS', tindakan: 'Rumah kosong (Jadwal Ulang: 01/01/2027)', foto_evidence: 'https://example.com/proof.jpg' };
const marked = { ...base, last_progress_at: '2026-12-31T02:30:00Z', last_progress_type: 'update_dismantle' };
const resolve = (rows, c = customer) => getCustomerProgress(c, indexProgressWorkOrders(rows));
test('assignment/start/text/photo alone are not progress', () => {
  for (const status_wo of ['DISPATCHED', 'ON PROGRESS']) assert.equal(resolve([{ ...base, status_wo }]).state, 'none');
});
test('explicit markers expose progress with one reschedule date and WIB', () => {
  const p = resolve([marked]);
  assert.equal(p.state, 'progress');
  assert.equal(p.dispatchId, 1);
  assert.equal(p.text, 'Rumah kosong');
  assert.equal(p.reschedule, '01/01/2027');
  assert.match(p.timeLabel, /09[.:]30.*WIB/);
  assert.equal(p.photo, base.foto_evidence);
});
test('markers work for Visit as well', () => {
  assert.equal(resolve([{ ...marked, tipe_wo: 'VISIT', last_progress_type: 'update_visit' }], { ...customer, aktivasi: 'Aktif' }).state, 'progress');
});
test('partial, wrong-type, and invalid timestamps are data errors', () => {
  for (const change of [{ last_progress_at: null }, { last_progress_type: null }, { last_progress_type: 'update_visit' }, { last_progress_at: 'bad' }]) assert.equal(resolve([{ ...marked, ...change }]).state, 'invalid');
});
test('completed WO and completed customer take priority', () => {
  assert.equal(resolve([{ ...marked, status_wo: 'DONE' }], { ...customer, activeWo: { id: 1 } }).state, 'completed');
  assert.equal(resolve([marked], { ...customer, aktivasi: 'Dismantled' }).state, 'completed');
});
test('old progress does not leak into new WO', () => {
  assert.equal(resolve([{ ...marked, status_wo: 'DONE' }, { ...base, id: 2 }]).state, 'none');
});
test('ambiguous active WOs are not guessed, explicit ID resolves', () => {
  const rows = [marked, { ...base, id: 2 }];
  assert.equal(resolve(rows).state, 'ambiguous');
  assert.equal(resolve(rows, { ...customer, activeWo: { id: 2 } }).state, 'none');
  assert.equal(resolve(rows, { ...customer, activeWo: { id: 1 } }).dispatchId, 1);
});
test('explicit missing/wrong-customer IDs cannot use another record', () => {
  assert.equal(resolve([marked], { ...customer, activeWo: { id: 99 } }).state, 'unavailable');
  assert.equal(resolve([{ ...marked, id_pelanggan: 'OTHER' }], { ...customer, activeWo: { id: 1 } }).state, 'invalid');
});
test('unrecognized/invalid schedule keeps original text', () => {
  for (const tindakan of ['Rumah kosong (Jadwal Ulang: besok)', 'Rumah kosong (Jadwal Ulang: 31/02/2027)']) {
    const p = resolve([{ ...marked, tindakan }]);
    assert.equal(p.text, tindakan);
    assert.equal(p.reschedule, '');
  }
});
test('reading progress never mutates helpdesk or report fields', () => {
  const c = { ...customer, catatanSuspend: 'Reminder', reasonDismantle: 'Alasan asli', tanggalDismantle: '2026-10-27' };
  const before = structuredClone(c);
  resolve([marked], c);
  assert.deepEqual(c, before);
});
test('unsafe evidence URLs are not linked', () => {
  assert.equal(resolve([{ ...marked, foto_evidence: 'javascript:alert(1)' }]).photo, '');
});
