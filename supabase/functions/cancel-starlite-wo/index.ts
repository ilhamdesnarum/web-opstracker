import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const IKR_BASE = 'https://ikr.starliteindonesia.com';
const PARTNER_BASE = 'https://api-mitra.starliteindonesia.com/mitra';
const DEFAULT_PARTNER_TOKEN =
  'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjA2ODA4N2Q5LTQ3MjItNDMxMi05OTAzLTg0YzJhYTViYmU0NiIsIm5hbWUiOiJBREkgUFJBU0VUWU8iLCJwaG9uZV9udW1iZXIiOiI2MjgxMjM0NTY5NSIsImVtYWlsIjoic3VwcG9ydEByYW5ldC5pZCIsInBhcnRuZXJfbWFzdGVyX2lkIjpbImZjN2E0YTFkLWY2ZDMtNGQxNi05MDBkLTFhYTk3MTU0OGFkMSJdLCJwYXJ0bmVyX25hbWUiOlsiREVTTkFSVU0gSkFZQSBBS0FTSEEiXSwibGFzdF9wYXNzd29yZF91cGRhdGUiOm51bGwsImlhdCI6MTc5MjA0MjM4MCwiZXhwIjoxODIzNTc4MzgwfQ.gwPy7CC5ct1I_vCp1-74DUrNgrAI8B9FsUR3EkPh_-c';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type LeadCred = { email: string; password: string };
type CancelItemInput = {
  idPelanggan: string;
  stasiun?: string;
  notes?: string;
};

function normalizeStationKey(raw?: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('tawang')) return 'tawang';
  if (s.includes('kradenan')) return 'kradenan';
  if (s.includes('sulur')) return 'sulur';
  if (s.includes('randublatung')) return 'randublatung';
  if (s.includes('wadu')) return 'wadu';
  if (s.includes('brumbung')) return 'brumbung';
  if (s.includes('krengseng')) return 'krengseng';
  if (s.includes('kaliwungu')) return 'kaliwungu';
  if (s.includes('weleri')) return 'weleri';
  if (s.includes('alastua')) return 'alastua';
  if (s.includes('kalibodri')) return 'kalibodri';
  return s.replace(/^st[-\s]*/i, '').trim();
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1];
    if (!part) return {};
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr = atob(padded);
    return JSON.parse(jsonStr);
  } catch {
    return {};
  }
}

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveStationFromPartner(idPelanggan: string): Promise<{ stationKey: string; leadEmail: string }> {
  const partnerToken = Deno.env.get('STARLITE_PARTNER_TOKEN') || DEFAULT_PARTNER_TOKEN;
  const auth = partnerToken.startsWith('Bearer ') ? partnerToken : `Bearer ${partnerToken}`;
  const res = await fetchJson(
    `${PARTNER_BASE}/customer/new?page=1&page_size=5&search=${encodeURIComponent(idPelanggan)}`,
    { headers: { Authorization: auth, Accept: 'application/json' } },
    12000,
  );
  const data = Array.isArray(res.json?.data) ? (res.json!.data as Array<Record<string, unknown>>) : [];
  const match = data.find((d) => {
    const cust = d?.customer_id as Record<string, unknown> | string | undefined;
    const cid = typeof cust === 'object' ? cust?.customer_id : cust;
    return String(cid || '').trim().toUpperCase() === idPelanggan.toUpperCase();
  });
  if (!match) return { stationKey: '', leadEmail: '' };

  const subs = Array.isArray(match.submit_request_ikr_id)
    ? (match.submit_request_ikr_id as Array<Record<string, unknown>>)
    : [];
  const sub = subs[0];
  const leadObj = sub?.ikr_lead_id as Record<string, unknown> | undefined;
  const leadEmail = String(leadObj?.email || '').trim().toLowerCase();
  const partnerObj = (leadObj?.ikr_partner_id ||
    (match.customer_id as Record<string, unknown>)?.ikr_partner_id) as Record<string, unknown> | undefined;
  const stationKey = normalizeStationKey(String(partnerObj?.name || ''));
  return { stationKey, leadEmail };
}

function extractCustomerIdFromIkrRow(row: Record<string, unknown>): string {
  const reqIkr = row?.request_ikr_id as Record<string, unknown> | undefined;
  const cust = reqIkr?.customer_id as Record<string, unknown> | string | undefined;
  const raw = typeof cust === 'object' ? cust?.customer_id : cust;
  return String(raw || '').trim().toUpperCase();
}

async function findWoInIkr(
  token: string,
  idPelanggan: string,
): Promise<{ woUuid: string; ikrStatus: string; ikrAssigned: boolean } | null> {
  const upperId = idPelanggan.trim().toUpperCase();
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

  for (const statusFilter of ['new', 'assigned', 'on-progress', 'cancel']) {
    const url = `${IKR_BASE}/ikr-kit/customer?page=1&pageSize=10&status=${statusFilter}&search=${encodeURIComponent(upperId)}`;
    const res = await fetchJson(url, { headers }, 12000);
    const list = Array.isArray(res.json?.result) ? (res.json!.result as Array<Record<string, unknown>>) : [];
    const hit = list.find((row) => extractCustomerIdFromIkrRow(row) === upperId);
    if (hit && hit.id) {
      return {
        woUuid: String(hit.id),
        ikrStatus: String(hit.status || statusFilter).toLowerCase(),
        ikrAssigned: Boolean(hit.ikr_id),
      };
    }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const leadsRaw = Deno.env.get('STARLITE_IKR_LEADS_JSON');
    if (!leadsRaw) {
      return new Response(
        JSON.stringify({ success: false, error: 'Secret STARLITE_IKR_LEADS_JSON belum dikonfigurasi di Supabase.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const leadsMap = JSON.parse(leadsRaw) as Record<string, LeadCred>;
    const leadsByEmail = new Map<string, { stationKey: string; cred: LeadCred }>();
    for (const [k, cred] of Object.entries(leadsMap)) {
      if (cred?.email) {
        leadsByEmail.set(cred.email.trim().toLowerCase(), { stationKey: k.toLowerCase(), cred });
      }
    }

    const body = await req.json();
    const rawItems = Array.isArray(body?.items) ? (body.items as CancelItemInput[]) : [];
    const defaultNotes = String(body?.notes || '').trim();
    const dryRun = Boolean(body?.dryRun);

    if (rawItems.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Daftar pelanggan (items) kosong.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
    if (!dryRun && !defaultNotes && rawItems.some((i) => !String(i.notes || '').trim())) {
      return new Response(
        JSON.stringify({ success: false, error: 'Alasan pembatalan (notes) wajib diisi.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Group items by stationKey -> fallback resolve via Partner API if needed
    const grouped = new Map<string, Array<{ idPelanggan: string; notes: string; cred: LeadCred }>>();
    const results: Array<Record<string, unknown>> = [];

    for (const item of rawItems) {
      const idPel = String(item.idPelanggan || '').trim().toUpperCase();
      if (!idPel) continue;
      const itemNotes = String(item.notes || defaultNotes).trim();

      let stationKey = normalizeStationKey(item.stasiun);
      let cred = stationKey ? leadsMap[stationKey] : undefined;

      if (!cred) {
        const resolved = await resolveStationFromPartner(idPel);
        if (resolved.leadEmail && leadsByEmail.has(resolved.leadEmail)) {
          const hit = leadsByEmail.get(resolved.leadEmail)!;
          stationKey = hit.stationKey;
          cred = hit.cred;
        } else if (resolved.stationKey && leadsMap[resolved.stationKey]) {
          stationKey = resolved.stationKey;
          cred = leadsMap[resolved.stationKey];
        }
      }

      if (!cred) {
        results.push({
          idPelanggan: idPel,
          stasiun: item.stasiun || '-',
          ok: false,
          status: 'no_lead_account',
          message: `Akun Lead IKR untuk stasiun "${item.stasiun || '-'}" tidak ditemukan.`,
        });
        continue;
      }

      if (!grouped.has(stationKey)) grouped.set(stationKey, []);
      grouped.get(stationKey)!.push({ idPelanggan: idPel, notes: itemNotes, cred });
    }

    const updatedSuccessIds: string[] = [];

    // Execute per station (login once per station!)
    for (const [stationKey, stationItems] of grouped.entries()) {
      const { cred } = stationItems[0];
      const loginRes = await fetchJson(
        `${IKR_BASE}/ikr-kit/auth/login`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email: cred.email, password: cred.password }),
        },
        15000,
      );

      const token = String(loginRes.json?.token || '');
      if (!loginRes.ok || !token) {
        const errMsg = String(loginRes.json?.message || `HTTP ${loginRes.status}`);
        for (const it of stationItems) {
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            ok: false,
            status: 'login_failed',
            message: `Login Lead ${stationKey} gagal: ${errMsg}`,
          });
        }
        continue;
      }

      const payload = decodeJwtPayload(token);
      const leadId = String(payload.id || '');
      const ikrHeaders = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };

      for (const it of stationItems) {
        const found = await findWoInIkr(token, it.idPelanggan);
        if (!found) {
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            ok: false,
            status: 'wo_not_found',
            message: 'WO tidak ditemukan di IKR Kit (kemungkinan belum masuk penugasan / masih Waiting Payment).',
          });
          continue;
        }

        if (found.ikrStatus === 'cancel') {
          updatedSuccessIds.push(it.idPelanggan);
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            woUuid: found.woUuid,
            ok: true,
            alreadyCanceled: true,
            status: 'already_canceled_apk',
            message: 'WO sudah berstatus cancel di IKR Kit.',
          });
          continue;
        }

        if (dryRun) {
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            woUuid: found.woUuid,
            ok: true,
            dryRun: true,
            status: 'ready_to_cancel',
            ikrStatus: found.ikrStatus,
            message: `Siap dibatalkan (status saat ini: ${found.ikrStatus}).`,
          });
          continue;
        }

        // Try direct cancel first
        let cancelRes = await fetchJson(
          `${IKR_BASE}/ikr-kit/visit/cancel/${found.woUuid}`,
          {
            method: 'PUT',
            headers: ikrHeaders,
            body: JSON.stringify({ notes: it.notes }),
          },
          15000,
        );

        // If pending/unassigned WO requires assignment to Lead before cancel, assign to Lead then cancel
        if (!cancelRes.ok && !found.ikrAssigned && leadId) {
          await fetchJson(
            `${IKR_BASE}/ikr-kit/assign-ikr`,
            {
              method: 'POST',
              headers: ikrHeaders,
              body: JSON.stringify({
                ikr_id: leadId,
                submit_request_ikr_id: [found.woUuid],
              }),
            },
            15000,
          );
          cancelRes = await fetchJson(
            `${IKR_BASE}/ikr-kit/visit/cancel/${found.woUuid}`,
            {
              method: 'PUT',
              headers: ikrHeaders,
              body: JSON.stringify({ notes: it.notes }),
            },
            15000,
          );
        }

        if (cancelRes.ok) {
          updatedSuccessIds.push(it.idPelanggan);
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            woUuid: found.woUuid,
            ok: true,
            status: 'canceled_apk',
            message: 'Berhasil dibatalkan di IKR Kit (siap eskalasi Dashboard Mitra).',
          });
        } else {
          const msg = String(cancelRes.json?.message || `HTTP ${cancelRes.status}`);
          results.push({
            idPelanggan: it.idPelanggan,
            stasiun: stationKey,
            woUuid: found.woUuid,
            ok: false,
            status: 'cancel_failed',
            message: `Gagal cancel di IKR Kit: ${msg}`,
          });
        }
      }
    }

    // Update Supabase status_partner = 'Sudah Cancel IKR Kit' for successful items
    if (!dryRun && updatedSuccessIds.length > 0) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL') || 'https://jtmferyskpbnacluyafs.supabase.co';
      const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '';
      if (supabaseKey) {
        const sb = createClient(supabaseUrl, supabaseKey);
        const CHUNK = 100;
        for (let i = 0; i < updatedSuccessIds.length; i += CHUNK) {
          const slice = updatedSuccessIds.slice(i, i + CHUNK);
          await sb
            .from('data_pelanggan')
            .update({ status_partner: 'Sudah Cancel IKR Kit', updated_at: new Date().toISOString() })
            .in('id_pelanggan', slice);
        }
      }
    }

    const successCount = results.filter((r) => r.ok).length;
    const failedCount = results.length - successCount;

    return new Response(
      JSON.stringify({
        success: true,
        dryRun,
        total: results.length,
        successCount,
        failedCount,
        updatedIds: updatedSuccessIds,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});

