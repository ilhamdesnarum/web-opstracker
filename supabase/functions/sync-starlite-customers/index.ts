import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const STARLITE_BASE = 'https://api-mitra.starliteindonesia.com/mitra';

const PARTNER_STATION_IDS: Record<string, string> = {
  Wadu: '22e3ea03b120584cc7f5f1fc72571f12',
  Randublatung: 'a3371976f338ec30d563cf5ff1bb5ad0',
  Sulur: '2573f4a2019695eae43dc3ab424fbfcd',
  Kradenan: '35f1e173a7ed98c3d1fce9353e1e9d91',
  Brumbung: 'a03dd0e8d8f2e878e58c684fbaa64483',
  Alastua: 'e4029158beceeec4420c71ced1ebca9b',
  Tawang: '972f9a002e04a16e6c423df80e80969c',
  Kaliwungu: '035f51aa3d54e5e284dd202a04b932c4',
  Kalibodri: 'd027f79d3c452111efc3949dec89a18f',
  Weleri: 'f94232b09359b914871ee59b276711f9',
  Krengseng: '6e574c1aea5332ef76ef425d07739588',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function formatKeWIB(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const str = String(isoString).trim();
    if (str.endsWith('Z') || str.includes('+') || (str.includes('T') && !str.includes(' '))) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const wibTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
        const y = wibTime.getUTCFullYear();
        const m = String(wibTime.getUTCMonth() + 1).padStart(2, '0');
        const day = String(wibTime.getUTCDate()).padStart(2, '0');
        const h = String(wibTime.getUTCHours()).padStart(2, '0');
        const min = String(wibTime.getUTCMinutes()).padStart(2, '0');
        const s = String(wibTime.getUTCSeconds()).padStart(2, '0');
        return `${y}-${m}-${day} ${h}:${min}:${s}`;
      }
    }
    return str.substring(0, 19).replace('T', ' ');
  } catch {
    return String(isoString).substring(0, 19).replace('T', ' ');
  }
}

function extractCoordinates(c: any): { lat: string; lng: string } {
  let lat = '';
  let lng = '';
  const cust = c?.customer_id && typeof c.customer_id === 'object' ? c.customer_id : null;

  if (cust) {
    if (cust.latitude != null && cust.latitude !== '') lat = String(cust.latitude).trim().replace(',', '.');
    if (cust.longitude != null && cust.longitude !== '') lng = String(cust.longitude).trim().replace(',', '.');
    if (!lat && cust.lat) lat = String(cust.lat).trim().replace(',', '.');
    if (!lng && (cust.lng || cust.long)) lng = String(cust.lng || cust.long).trim().replace(',', '.');
  }
  if (!lat && c?.latitude != null && c.latitude !== '') lat = String(c.latitude).trim().replace(',', '.');
  if (!lng && c?.longitude != null && c.longitude !== '') lng = String(c.longitude).trim().replace(',', '.');
  if ((!lat || !lng) && c?.sales_visit_id) {
    if (!lat && (c.sales_visit_id.latitude || c.sales_visit_id.lat)) {
      lat = String(c.sales_visit_id.latitude || c.sales_visit_id.lat).trim().replace(',', '.');
    }
    if (!lng && (c.sales_visit_id.longitude || c.sales_visit_id.lng || c.sales_visit_id.long)) {
      lng = String(c.sales_visit_id.longitude || c.sales_visit_id.lng || c.sales_visit_id.long).trim().replace(',', '.');
    }
  }
  return { lat, lng };
}

function extractOdpInfo(c: any): { odp: string; portOdp: string } {
  let odp = '';
  let portOdp = '';
  if (c?.installation_info_id) {
    const instList = Array.isArray(c.installation_info_id) ? c.installation_info_id : [c.installation_info_id];
    const inst = instList[0];
    if (inst) {
      portOdp = inst.port_number != null ? String(inst.port_number) : (inst.port ? String(inst.port) : '');
      if (inst.device_id) odp = inst.device_id.code || inst.device_id.name || '';
    }
  }
  if (!odp) odp = c?.odp || c?.odp_name || c?.odp_code || c?.fat_code || '';
  if (!portOdp) portOdp = c?.port_odp || c?.port || c?.odp_port || '';
  return { odp, portOdp };
}

function extractRegDate(c: any): string {
  const cust = c?.customer_id && typeof c.customer_id === 'object' ? c.customer_id : null;
  const createdAtUtc = c?.created_ats || c?.created_at || cust?.created_ats || cust?.created_at;
  if (createdAtUtc) return formatKeWIB(createdAtUtc);

  const rawReg = c?.registration_date || cust?.registration_date || c?.request_ikr_id?.registration_date;
  if (rawReg) {
    const d = new Date(String(rawReg).trim());
    if (!isNaN(d.getTime())) {
      const wibTime = new Date(d.getTime() + 14 * 60 * 60 * 1000);
      const y = wibTime.getUTCFullYear();
      const m = String(wibTime.getUTCMonth() + 1).padStart(2, '0');
      const day = String(wibTime.getUTCDate()).padStart(2, '0');
      const h = String(wibTime.getUTCHours()).padStart(2, '0');
      const min = String(wibTime.getUTCMinutes()).padStart(2, '0');
      const s = String(wibTime.getUTCSeconds()).padStart(2, '0');
      return `${y}-${m}-${day} ${h}:${min}:${s}`;
    }
    return formatKeWIB(rawReg);
  }
  return '';
}

function extractSnOnt(c: any): string {
  if (Array.isArray(c?.ont_id) && c.ont_id.length > 0) {
    return c.ont_id[0].sn || c.ont_id[0].serial_number || '';
  }
  return c?.sn_ont || c?.sn || '';
}

function extractSalesName(c: any): string {
  const cust = c?.customer_id && typeof c.customer_id === 'object' ? c.customer_id : null;
  if (c?.sales_id?.name) return String(c.sales_id.name).trim();
  if (cust?.sales_id?.name) return String(cust.sales_id.name).trim();
  if (c?.sales_name) return String(c.sales_name).trim();
  if (cust?.sales_name) return String(cust.sales_name).trim();
  const src = String(c?.source_text || cust?.source_text || '').toLowerCase();
  if (src === 'app' || src === 'web' || src === 'self_register') return 'Daftar Mandiri';
  return '';
}

function extractPartnerBillingAndDevice(item: any): Record<string, any> {
  const c = item?.customer_id && typeof item.customer_id === 'object' ? item.customer_id : item;
  const bills = Array.isArray(c?.billing_id) ? c.billing_id : [];
  const sortedBills = [...bills].sort((a, b) => Number(b?.billing_number || 0) - Number(a?.billing_number || 0));
  const latestBill = sortedBills[0] || null;
  const settledBill = sortedBills.find((b) => String(b?.payment_status || '').toLowerCase() === 'settle') || null;
  const pkg = c?.package_id || latestBill?.package_id || null;
  const regPkg = pkg?.register_package_id || null;
  const ontFirst = Array.isArray(c?.ont_id) && c.ont_id.length > 0 ? c.ont_id[0] : null;
  const subReq = Array.isArray(item?.submit_request_ikr_id) && item.submit_request_ikr_id.length > 0
    ? item.submit_request_ikr_id[0]
    : null;

  const ikrStat = String(item?.ikr_status || c?.ikr_status || '').toLowerCase();
  const firstPay = String(c?.first_payment_status || '').toLowerCase();
  const rawPayStatus = latestBill?.payment_status || (firstPay.includes('belum') ? 'waiting-first-payment' : '');
  const isWaitingFirstPay =
    ikrStat === 'waiting-first-payment' ||
    String(c?.status || '').toLowerCase() === 'waiting-first-payment' ||
    firstPay.includes('belum');

  const subStat = String(subReq?.status || '').toLowerCase();
  let partnerStage: string | null = null;
  if (isWaitingFirstPay) {
    partnerStage = 'Menunggu Pembayaran Pertama';
  } else if (ikrStat === 'process-activate-internet' || subStat === 'on-progress' || subStat === 'assigned') {
    partnerStage = 'Proses WO IKR';
  } else if (ikrStat === 'process-installation' && (subStat === 'pending' || subReq)) {
    partnerStage = 'Penugasan IKR';
  } else if (ikrStat.includes('waiting') || String(c?.status || '').toLowerCase().includes('waiting')) {
    partnerStage = 'Menunggu Jadwal Pemasangan';
  }

  const assignedIkrName = subReq?.ikr_id?.name || item?.ikr_id?.name || c?.ikr_id?.name || '';
  const leadIkrName = subReq?.ikr_lead_id?.name || item?.ikr_lead_id?.name || c?.ikr_lead_id?.name || '';
  const resolvedIkrDisplay = assignedIkrName
    ? String(assignedIkrName).trim()
    : (leadIkrName ? `Lead: ${String(leadIkrName).trim()}` : null);

  const out: Record<string, any> = {};
  if (partnerStage) out.status_partner = partnerStage;
  out.ikr_partner = resolvedIkrDisplay;
  if (pkg?.name) out.nama_paket = String(pkg.name).trim();
  const rawHarga = regPkg?.price ?? latestBill?.price;
  if (rawHarga !== undefined && rawHarga !== null && rawHarga !== '') out.harga_paket = Number(rawHarga);
  if (regPkg?.speed_up_to) out.kecepatan_paket = String(regPkg.speed_up_to).trim();
  const rawDuration = regPkg?.duration ?? latestBill?.duration;
  if (rawDuration !== undefined && rawDuration !== null && rawDuration !== '') out.masa_berlaku = Number(rawDuration);
  const rawBayarDate = settledBill?.payment_date || latestBill?.payment_date;
  if (rawBayarDate) out.tgl_bayar = String(rawBayarDate).slice(0, 10);
  if (latestBill?.billing_date) out.tgl_terbit = String(latestBill.billing_date).slice(0, 10);
  if (latestBill?.due_date) out.tgl_jatuh_tempo = String(latestBill.due_date).slice(0, 10);
  if (latestBill?.expire_date) out.expire_date_bill = String(latestBill.expire_date).slice(0, 10);
  const rawBillingNum = settledBill?.billing_number ?? latestBill?.billing_number;
  if (rawBillingNum !== undefined && rawBillingNum !== null && rawBillingNum !== '') out.pembayaran_ke = Number(rawBillingNum);
  if (rawPayStatus) out.status_pembayaran = String(rawPayStatus).trim();
  if (settledBill?.billing_invoice || latestBill?.billing_invoice) {
    out.no_invoice = String(settledBill?.billing_invoice || latestBill?.billing_invoice).trim();
  }
  const rawTotal = settledBill?.total_price ?? latestBill?.total_price;
  if (rawTotal !== undefined && rawTotal !== null && rawTotal !== '') out.total_tagihan = Number(rawTotal);
  const leadSales = c?.sales_id?.parent_id?.name ? String(c.sales_id.parent_id.name).trim() : null;
  if (leadSales) out.lead_sales = leadSales;
  if (ontFirst?.brand) out.brand_ont = String(ontFirst.brand).trim();
  if (ontFirst?.serial_number) out.sn_ont_extra = String(ontFirst.serial_number).trim();
  if (c?.user_ppoe_id?.username) out.pppoe_username = String(c.user_ppoe_id.username).trim();
  return out;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 15000) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return await res.json();
}

async function runNewCustomerSync(supabase: any, starliteHeaders: Record<string, string>) {
  // Hemat egress: hanya tarik pelanggan yang belum berstatus 'Sudah' (WAITING / PENDING / KENDALA)
  const { data: nonActiveRows, error: qErr } = await supabase
    .from('data_pelanggan')
    .select('id_pelanggan, status_aktivasi, status_ikr, status_partner, ikr_partner, status_pembayaran')
    .neq('status_aktivasi', 'Sudah')
    .limit(2500);
  if (qErr) throw qErr;

  const nonActiveMap = new Map<string, any>();
  for (const r of nonActiveRows || []) {
    const id = String(r.id_pelanggan || '').trim().toUpperCase();
    if (id) nonActiveMap.set(id, r);
  }

  const stationEntries = Object.entries(PARTNER_STATION_IDS);
  const stationNewResults = await Promise.allSettled(
    stationEntries.map(async ([stationName, partnerId]) => {
      const json = await fetchJsonWithTimeout(
        `${STARLITE_BASE}/customer/new?page=1&page_size=10&sort_order=DESC&sales_partner_id=${partnerId}`,
        starliteHeaders
      );
      return { stationName, items: Array.isArray(json?.data) ? json.data : [] };
    })
  );

  const candidateIds = new Set<string>();
  const parsedNewItems: Array<{ stationName: string; item: any; idPelanggan: string; idUpper: string }> = [];

  for (const settled of stationNewResults) {
    if (settled.status !== 'fulfilled') continue;
    const { stationName, items } = settled.value;
    for (const item of items) {
      const rawId = item?.customer_id && typeof item.customer_id === 'string'
        ? item.customer_id
        : item?.customer_id?.customer_id;
      const idPelanggan = String(rawId || '').trim();
      if (!idPelanggan) continue;
      const idUpper = idPelanggan.toUpperCase();
      candidateIds.add(idPelanggan);
      parsedNewItems.push({ stationName, item, idPelanggan, idUpper });
    }
  }

  // Cek apakah candidateIds sudah ada di data_pelanggan (termasuk yang statusnya sudah 'Sudah')
  const existingSet = new Set<string>(nonActiveMap.keys());
  if (candidateIds.size > 0) {
    const { data: matchedRows } = await supabase
      .from('data_pelanggan')
      .select('id_pelanggan')
      .in('id_pelanggan', Array.from(candidateIds));
    for (const r of matchedRows || []) {
      if (r.id_pelanggan) existingSet.add(String(r.id_pelanggan).trim().toUpperCase());
    }
  }

  const toInsert: any[] = [];
  const toUpdate: Array<{ id_pelanggan: string; payload: Record<string, any> }> = [];

  for (const { stationName, item, idPelanggan, idUpper } of parsedNewItems) {
    const { expire_date_bill: _exp, sn_ont_extra: snExtra, ...billingDevice } = extractPartnerBillingAndDevice(item);
    if (!existingSet.has(idUpper)) {
      const c = item?.customer_id && typeof item.customer_id === 'object' ? item.customer_id : item;
      const { lat, lng } = extractCoordinates(item);
      const { odp, portOdp } = extractOdpInfo(item);
      const tglReg = extractRegDate(item);
      const namaSales = extractSalesName(item);
      const snOnt = extractSnOnt(item) || snExtra || null;

      toInsert.push({
        id_pelanggan: idPelanggan,
        nama_pelanggan: item?.name || c?.name || '',
        nomor_hp: item?.phone_number || c?.phone_number || '',
        alamat: item?.address || c?.address || '',
        catatan: item?.notes || '',
        stasiun: stationName === 'Tawang' ? 'Semarang Tawang' : stationName,
        status_ikr: 'Belum',
        status_aktivasi: 'Belum',
        odp,
        port_odp: portOdp,
        nama_sales: namaSales,
        tanggal_registrasi: tglReg,
        sn_ont: snOnt,
        ...billingDevice,
        ...(lat ? { latitude: lat } : {}),
        ...(lng ? { longitude: lng } : {}),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      existingSet.add(idUpper);
    } else if (nonActiveMap.has(idUpper)) {
      const prev = nonActiveMap.get(idUpper);
      const nextStage = billingDevice.status_partner || null;
      const nextIkr = billingDevice.ikr_partner ?? null;
      const nextPay = billingDevice.status_pembayaran || null;

      const changed =
        (nextStage && nextStage !== (prev.status_partner || null)) ||
        (nextIkr !== (prev.ikr_partner || null)) ||
        (nextPay && nextPay !== (prev.status_pembayaran || null));

      if (changed) {
        toUpdate.push({
          id_pelanggan: idPelanggan,
          payload: {
            ...billingDevice,
            ...(snExtra ? { sn_ont: snExtra } : {}),
            updated_at: new Date().toISOString(),
          },
        });
      }
    }
  }

  let insertedCount = 0;
  let updatedWaitingCount = 0;
  let reactivatedFromWaitingCount = 0;

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('data_pelanggan')
      .upsert(toInsert, { onConflict: 'id_pelanggan', ignoreDuplicates: true });
    if (insErr) throw insErr;
    insertedCount = toInsert.length;
  }

  for (const u of toUpdate) {
    const { error: updErr } = await supabase
      .from('data_pelanggan')
      .update(u.payload)
      .eq('id_pelanggan', u.id_pelanggan);
    if (!updErr) updatedWaitingCount++;
  }

  // Cek halaman 1 /customer/active per stasiun untuk WAITING yang langsung aktif
  const stationActiveResults = await Promise.allSettled(
    stationEntries.map(async ([stationName, partnerId]) => {
      const json = await fetchJsonWithTimeout(
        `${STARLITE_BASE}/customer/active?page=1&page_size=10&sales_partner_id=${partnerId}`,
        starliteHeaders
      );
      return { stationName, items: Array.isArray(json?.data) ? json.data : [] };
    })
  );

  for (const settled of stationActiveResults) {
    if (settled.status !== 'fulfilled') continue;
    for (const item of settled.value.items) {
      const rawId = item?.customer_id && typeof item.customer_id === 'string'
        ? item.customer_id
        : item?.customer_id?.customer_id;
      const idPelanggan = String(rawId || '').trim();
      if (!idPelanggan) continue;
      const prev = nonActiveMap.get(idPelanggan.toUpperCase());
      if (!prev) continue;
      const prevAkt = String(prev.status_aktivasi || '').trim().toUpperCase();
      if (prevAkt === 'SUSPEND' || prevAkt.includes('DISMANTLE')) continue;

      const { expire_date_bill: expBill, sn_ont_extra: snExtra, ...billingDevice } = extractPartnerBillingAndDevice(item);
      const snOnt = extractSnOnt(item) || snExtra || null;
      const { odp, portOdp } = extractOdpInfo(item);

      const patchPayload: Record<string, any> = {
        status_ikr: 'Sudah',
        status_aktivasi: 'Sudah',
        ...billingDevice,
        ...(expBill ? { tanggal_berakhir: expBill } : {}),
        ...(snOnt ? { sn_ont: snOnt } : {}),
        ...(odp ? { odp } : {}),
        ...(portOdp ? { port_odp: portOdp } : {}),
        updated_at: new Date().toISOString(),
      };

      const { error: actErr } = await supabase
        .from('data_pelanggan')
        .update(patchPayload)
        .eq('id_pelanggan', idPelanggan);
      if (!actErr) reactivatedFromWaitingCount++;
    }
  }

  return {
    mode: 'new',
    insertedCount,
    updatedWaitingCount,
    activatedWaitingCount: reactivatedFromWaitingCount,
  };
}

async function runSuspendSync(supabase: any, starliteHeaders: Record<string, string>) {
  // Tarik daftar pelanggan suspend aktif dari Starlite (page_size=50, biasanya hanya 5-7 halaman)
  const firstJson = await fetchJsonWithTimeout(
    `${STARLITE_BASE}/customer/suspend?page=1&page_size=50&sort_order=DESC&status=suspend`,
    starliteHeaders
  );
  const allSuspendItems: any[] = Array.isArray(firstJson?.data) ? [...firstJson.data] : [];
  const totalCount = Number(firstJson?.count || allSuspendItems.length);
  const totalPages = Math.min(20, Math.ceil(totalCount / 50));

  if (totalPages > 1) {
    const pagePromises = [];
    for (let p = 2; p <= totalPages; p++) {
      pagePromises.push(
        fetchJsonWithTimeout(
          `${STARLITE_BASE}/customer/suspend?page=${p}&page_size=50&sort_order=DESC&status=suspend`,
          starliteHeaders
        ).catch(() => ({ data: [] }))
      );
    }
    const pages = await Promise.all(pagePromises);
    for (const pg of pages) {
      if (Array.isArray(pg?.data)) allSuspendItems.push(...pg.data);
    }
  }

  const activeIsolirMap = new Map<string, { idPelanggan: string; lateDays: number; billingExtra: Record<string, any> }>();
  for (const item of allSuspendItems) {
    const c = item?.customer_id && typeof item.customer_id === 'object' ? item.customer_id : item;
    const rawId = c?.customer_id || (typeof item?.customer_id === 'string' ? item.customer_id : '');
    const idPelanggan = String(rawId || '').trim();
    if (!idPelanggan) continue;

    const bills = Array.isArray(c?.billing_id) ? c.billing_id : [];
    const latestBill = [...bills].sort((a, b) => Number(b?.billing_number || 0) - Number(a?.billing_number || 0))[0] || null;
    const expDateStr = latestBill?.expire_date || c?.expire_date || item?.expire_date;
    let lateDays = 0;
    if (expDateStr) {
      const expMs = new Date(expDateStr).getTime();
      if (!isNaN(expMs) && Date.now() > expMs) {
        lateDays = Math.max(0, Math.floor((Date.now() - expMs) / 86400000));
      }
    }

    const { expire_date_bill: expBill, sn_ont_extra: _sn, ...billingExtra } = extractPartnerBillingAndDevice(item);
    if (expBill) billingExtra.tanggal_berakhir = expBill;
    activeIsolirMap.set(idPelanggan.toUpperCase(), { idPelanggan, lateDays, billingExtra });
  }

  // Ambil hanya pelanggan yang saat ini berstatus Suspend di Supabase (~270 baris)
  const { data: localSuspendRows, error: susErr } = await supabase
    .from('data_pelanggan')
    .select('id_pelanggan, status_aktivasi, telat_bayar_hari')
    .ilike('status_aktivasi', 'suspend');
  if (susErr) throw susErr;

  const localSuspendSet = new Set<string>();
  let reactivatedCount = 0;

  for (const r of localSuspendRows || []) {
    const id = String(r.id_pelanggan || '').trim();
    const idUpper = id.toUpperCase();
    if (!idUpper) continue;
    localSuspendSet.add(idUpper);

    if (!activeIsolirMap.has(idUpper)) {
      const { error: reactErr } = await supabase
        .from('data_pelanggan')
        .update({
          status_aktivasi: 'Sudah',
          status_ikr: 'Sudah',
          telat_bayar_hari: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id_pelanggan', id);
      if (!reactErr) reactivatedCount++;
    }
  }

  // Cek pelanggan yang masuk daftar suspend Starlite namun di Supabase masih berstatus 'Sudah' / 'AKTIF'
  const suspendIds = Array.from(activeIsolirMap.values()).map((v) => v.idPelanggan);
  let suspendedCount = 0;

  if (suspendIds.length > 0) {
    for (let i = 0; i < suspendIds.length; i += 200) {
      const chunk = suspendIds.slice(i, i + 200);
      const { data: matched } = await supabase
        .from('data_pelanggan')
        .select('id_pelanggan, status_aktivasi')
        .in('id_pelanggan', chunk);

      for (const row of matched || []) {
        const curStat = String(row.status_aktivasi || '').trim().toUpperCase();
        if (curStat !== 'SUDAH' && curStat !== 'AKTIF') continue;
        const apiEntry = activeIsolirMap.get(String(row.id_pelanggan).trim().toUpperCase());
        if (!apiEntry) continue;

        const { error: updErr } = await supabase
          .from('data_pelanggan')
          .update({
            status_aktivasi: 'Suspend',
            telat_bayar_hari: apiEntry.lateDays,
            ...apiEntry.billingExtra,
            updated_at: new Date().toISOString(),
          })
          .eq('id_pelanggan', row.id_pelanggan);
        if (!updErr) suspendedCount++;
      }
    }
  }

  return {
    mode: 'suspend',
    partnerSuspendTotal: activeIsolirMap.size,
    suspendedCount,
    reactivatedCount,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const starliteToken = Deno.env.get('STARLITE_PARTNER_TOKEN');

    if (!starliteToken) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing STARLITE_PARTNER_TOKEN secret in Supabase Edge Function' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const authHeader = starliteToken.startsWith('Bearer ') ? starliteToken : `Bearer ${starliteToken}`;
    const starliteHeaders = { Authorization: authHeader, Accept: 'application/json' };
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    let mode = 'new';
    try {
      const body = await req.json();
      if (body?.mode === 'suspend' || body?.mode === 'new' || body?.mode === 'all') {
        mode = body.mode;
      }
    } catch {
      // default 'new'
    }

    const startedAt = Date.now();
    const results: Record<string, any> = {};

    if (mode === 'new' || mode === 'all') {
      results.new = await runNewCustomerSync(supabase, starliteHeaders);
    }
    if (mode === 'suspend' || mode === 'all') {
      results.suspend = await runSuspendSync(supabase, starliteHeaders);
    }

    return new Response(
      JSON.stringify({
        success: true,
        durationMs: Date.now() - startedAt,
        ...results,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});

