// =========================================================================
// SCRIPT SINKRONISASI PELANGGAN AKTIF MASSAL -> SUPABASE (NODE.JS)
// =========================================================================
// Khusus menarik seluruh data Pelanggan Aktif (Active)
// =========================================================================

try {
  process.loadEnvFile();
} catch (e) {
  // .env file is optional
}

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jtmferyskpbnacluyafs.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const PARTNER_TOKEN = process.env.STARLITE_PARTNER_TOKEN;
const PARTNER_COOKIE = process.env.STARLITE_PARTNER_COOKIE;

if (!PARTNER_TOKEN || !SUPABASE_KEY) {
  console.error("❌ ERROR: STARLITE_PARTNER_TOKEN atau SUPABASE_KEY tidak ditemukan di environment variables!");
  process.exit(1);
}

const PARTNER_STATION_IDS = {
  "Wadu": "22e3ea03b120584cc7f5f1fc72571f12",
  "Randublatung": "a3371976f338ec30d563cf5ff1bb5ad0",
  "Sulur": "2573f4a2019695eae43dc3ab424fbfcd",
  "Kradenan": "35f1e173a7ed98c3d1fce9353e1e9d91",
  "Brumbung": "a03dd0e8d8f2e878e58c684fbaa64483",
  "Alastua": "e4029158beceeec4420c71ced1ebca9b",
  "Tawang": "972f9a002e04a16e6c423df80e80969c",
  "Kaliwungu": "035f51aa3d54e5e284dd202a04b932c4",
  "Kalibodri": "d027f79d3c452111efc3949dec89a18f",
  "Weleri": "f94232b09359b914871ee59b276711f9",
  "Krengseng": "6e574c1aea5332ef76ef425d07739588"
};

function formatKeWIB(isoString) {
  if (!isoString) return "";
  try {
    const str = String(isoString).trim();
    if (str.endsWith("Z") || str.includes("+") || (str.includes("T") && !str.includes(" "))) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const wibTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
        const y = wibTime.getUTCFullYear();
        const m = String(wibTime.getUTCMonth() + 1).padStart(2, "0");
        const day = String(wibTime.getUTCDate()).padStart(2, "0");
        const h = String(wibTime.getUTCHours()).padStart(2, "0");
        const min = String(wibTime.getUTCMinutes()).padStart(2, "0");
        const s = String(wibTime.getUTCSeconds()).padStart(2, "0");
        return `${y}-${m}-${day} ${h}:${min}:${s}`;
      }
    }
    return str.substring(0, 19).replace("T", " ");
  } catch (e) {
    return String(isoString).substring(0, 19).replace("T", " ");
  }
}

/**
 * Ekstrak tanggal aktivasi / IKR awal yang resmi dari API Starlite.
 * Memprioritaskan request_ikr_id.done_at atau tagihan awal (type === 'initial' / billing_number === 1),
 * dan sengaja TIDAK mengambil payment_date tagihan bulanan terbaru agar histori aktivasi awal tidak tertimpa.
 */
function extractInitialActivationDate(customer) {
  if (!customer) return "";
  if (customer.request_ikr_id && customer.request_ikr_id.done_at) {
    return formatKeWIB(customer.request_ikr_id.done_at);
  }
  if (Array.isArray(customer.billing_id) && customer.billing_id.length > 0) {
    const initialBill = customer.billing_id.find(
      x => x && x.payment_date && (x.type === 'initial' || Number(x.billing_number) === 1)
    );
    if (initialBill) return formatKeWIB(initialBill.payment_date);
  }
  if (customer.request_ikr_id && customer.request_ikr_id.updated_at) {
    return formatKeWIB(customer.request_ikr_id.updated_at);
  }
  if (customer.created_ats) {
    return formatKeWIB(customer.created_ats);
  }
  return "";
}


/**
 * Ekstrak informasi Tagihan terbaru, Paket, Lead Sales, dan Perangkat (ONT/PPPoE)
 * dari objek customer API Partner Starlite.
 */
function extractPartnerBillingAndDevice(customer) {
  let latestBill = null;
  if (Array.isArray(customer?.billing_id) && customer.billing_id.length > 0) {
    const validBills = customer.billing_id.filter(Boolean);
    validBills.sort((a, b) => {
      const numDiff = Number(b.billing_number || 0) - Number(a.billing_number || 0);
      if (numDiff !== 0) return numDiff;
      return String(b.billing_date || b.expire_date || '').localeCompare(String(a.billing_date || a.expire_date || ''));
    });
    latestBill = validBills[0] || null;
  }

  const pkg = latestBill?.package_id || latestBill?.regional_package_id?.package_id || null;
  const regPkg = latestBill?.regional_package_id || null;

  const rawHarga = regPkg?.price ?? latestBill?.amount;
  const rawTotal = latestBill?.grand_total ?? latestBill?.amount;
  const rawDuration = regPkg?.duration;
  const rawBillingNum = latestBill?.billing_number;

  const ontFirst = Array.isArray(customer?.ont_id) && customer.ont_id.length > 0 ? customer.ont_id[0] : null;
  const leadSales = customer?.sales_id && typeof customer.sales_id === 'object' && customer.sales_id.parent_id && typeof customer.sales_id.parent_id === 'object'
    ? String(customer.sales_id.parent_id.name || '').trim() || null
    : null;

  return {
    nama_paket: pkg?.name ? String(pkg.name).trim() : null,
    harga_paket: rawHarga !== undefined && rawHarga !== null && rawHarga !== '' ? Number(rawHarga) : null,
    kecepatan_paket: regPkg?.speed_up_to ? String(regPkg.speed_up_to).trim() : null,
    masa_berlaku: rawDuration !== undefined && rawDuration !== null && rawDuration !== '' ? Number(rawDuration) : null,
    tgl_bayar: latestBill?.payment_date ? String(latestBill.payment_date).slice(0, 10) : null,
    tgl_terbit: latestBill?.billing_date ? String(latestBill.billing_date).slice(0, 10) : null,
    tgl_jatuh_tempo: latestBill?.due_date ? String(latestBill.due_date).slice(0, 10) : null,
    expire_date_bill: latestBill?.expire_date ? String(latestBill.expire_date).slice(0, 10) : null,
    pembayaran_ke: rawBillingNum !== undefined && rawBillingNum !== null && rawBillingNum !== '' ? Number(rawBillingNum) : null,
    status_pembayaran: latestBill?.payment_status ? String(latestBill.payment_status).trim() : null,
    no_invoice: latestBill?.billing_invoice ? String(latestBill.billing_invoice).trim() : null,
    total_tagihan: rawTotal !== undefined && rawTotal !== null && rawTotal !== '' ? Number(rawTotal) : null,
    lead_sales: leadSales,
    brand_ont: ontFirst?.brand ? String(ontFirst.brand).trim() : null,
    sn_ont: ontFirst?.serial_number ? String(ontFirst.serial_number).trim() : null,
    pppoe_username: customer?.user_ppoe_id?.username ? String(customer.user_ppoe_id.username).trim() : null
  };
}

async function checkExistingInSupabase(customerIds) {
  const map = new Map();
  if (!customerIds || customerIds.length === 0) return map;

  const rawCleanIds = customerIds
    .map(id => String(id || '').trim().replace(/['"(),]/g, ''))
    .filter(Boolean);
  if (rawCleanIds.length === 0) return map;

  const idSet = new Set();
  rawCleanIds.forEach(id => {
    idSet.add(id);
    idSet.add(id.toUpperCase());
    idSet.add(id.toLowerCase());
  });
  const allIdsToSearch = Array.from(idSet);

  for (let i = 0; i < allIdsToSearch.length; i += 50) {
    const chunk = allIdsToSearch.slice(i, i + 50);
    const formattedIn = chunk.map(id => `"${id.replace(/"/g, '')}"`).join(',');
    const url = `${SUPABASE_URL}/rest/v1/data_pelanggan?id_pelanggan=in.(${encodeURIComponent(formattedIn)})&select=id_pelanggan,odp,port_odp,nama_sales,tanggal_registrasi,tgl_aktivasi,tgl_ikr,status_aktivasi,sn_ont`;

    let retries = 2;
    while (retries >= 0) {
      try {
        const res = await fetch(url, {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`
          },
          signal: AbortSignal.timeout(20000)
        });
        if (res.ok) {
          const found = await res.json();
          for (const f of found) {
            if (f && f.id_pelanggan) {
              const trimmed = String(f.id_pelanggan).trim();
              map.set(trimmed, f);
              map.set(trimmed.toUpperCase(), f);
              map.set(trimmed.toLowerCase(), f);
            }
          }
          break;
        } else {
          retries--;
          if (retries >= 0) await new Promise(r => setTimeout(r, 1000));
        }
      } catch (e) {
        retries--;
        if (retries >= 0) await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  return map;
}

async function upsertToSupabase(rows, prefer = 'resolution=merge-duplicates') {
  if (!rows || rows.length === 0) return true;
  const url = `${SUPABASE_URL}/rest/v1/data_pelanggan?on_conflict=id_pelanggan`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': prefer
      },
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) {
      const txt = await res.text();
      console.error(`   ❌ Supabase Upsert Error (${res.status}):`, txt);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`   ❌ Supabase Network Error:`, err.message);
    return false;
  }
}


async function main() {
  const t0 = Date.now();
  console.log("=================================================================");
  console.log("📦 MEMULAI SINKRONISASI PELANGGAN AKTIF (MASSAL) -> SUPABASE");
  console.log("=================================================================");

  const targetStations = process.env.SYNC_STATIONS && process.env.SYNC_STATIONS !== 'ALL'
    ? process.env.SYNC_STATIONS.split(",") 
    : Object.keys(PARTNER_STATION_IDS);

  console.log(`📌 Target Stasiun: [${targetStations.join(", ")}]\n`);

  let grandTotalFetched = 0;
  let grandTotalUpserted = 0;

  const headers = {
    "Authorization": PARTNER_TOKEN,
    "Cookie": PARTNER_COOKIE,
    "Accept": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
  };

  let stationIndex = 1;
  for (const stationName of targetStations) {
    const partnerId = PARTNER_STATION_IDS[stationName];
    if (!partnerId) continue;

    console.log(`\n🏢 [${stationIndex}/${targetStations.length}] Memproses Stasiun: ${stationName.toUpperCase()}`);
    const stationRows = [];

    let page = 1;
    const pageSize = 10; // API Starlite baru membatasi baku 10 data per halaman
    let hasMore = true;
    let statusCount = 0;
    let consecutiveErrors = 0;

    while (hasMore) {
      // Menghapus sort_order=DESC barangkali membebani query database mereka
      const urlList = `https://api-mitra.starliteindonesia.com/mitra/customer/active?page=${page}&page_size=${pageSize}&sales_partner_id=${partnerId}`;

      let response = null;
      let retry = 0;
      let lastErr = "";

      while (retry <= 4) {
        try {
          response = await fetch(urlList, { 
            headers,
            signal: AbortSignal.timeout(45000)
          });
          if (response && response.ok) break;
          lastErr = `HTTP ${response ? response.status : 'No Response'}`;
          retry++;
          if (retry <= 4) {
            console.log(`      ⏳ Retry ${retry}/4 (Alasan: ${lastErr}), jeda ${retry * 2.5}s...`);
            await new Promise(r => setTimeout(r, retry * 2500));
          }
        } catch (fetchErr) {
          lastErr = fetchErr.name === 'TimeoutError' ? 'Timeout 45s' : fetchErr.message;
          retry++;
          if (retry <= 4) {
            console.log(`      ⏳ Retry ${retry}/4 (Error: ${lastErr}), jeda ${retry * 2.5}s...`);
            await new Promise(r => setTimeout(r, retry * 2500));
          }
        }
      }

      if (!response || !response.ok) {
        consecutiveErrors++;
        console.log(`   ❌ Gagal pada halaman ${page} (${lastErr}). Server Starlite down/overload.`);
        console.log(`   ⏱️  Memberikan jeda istirahat (cooldown) 30 detik untuk server Starlite...`);
        await new Promise(r => setTimeout(r, 30000));
        
        if (consecutiveErrors >= 5) {
          console.log(`   🚨 Terlalu banyak error beruntun (5x). Menghentikan penarikan untuk stasiun ini.`);
          break;
        }
        
        console.log(`   ⏭️ Lanjut coba tarik halaman ${page + 1}...`);
        page++;
        continue;
      }
      
      consecutiveErrors = 0;

      try {
        const json = await response.json();
        const customers = json?.data || [];
        if (!customers || customers.length === 0) {
          hasMore = false;
          break;
        }

        for (const customer of customers) {
          if (!customer) continue;

          const idPelanggan = customer.customer_id && typeof customer.customer_id === "string" ? customer.customer_id : (customer.customer_id ? customer.customer_id.customer_id : "");
          if (!idPelanggan) continue;

          const nama = customer.name || (customer.customer_id ? customer.customer_id.name : "");
          const telepon = customer.phone_number || (customer.customer_id ? customer.customer_id.phone_number : "");
          const alamat = customer.address || (customer.customer_id ? customer.customer_id.address : "");
          const patokan = customer.notes || "";

          let odp = "";
          let portOdp = "";
          if (customer.installation_info_id) {
            const instArr = Array.isArray(customer.installation_info_id) ? customer.installation_info_id : [customer.installation_info_id];
            if (instArr.length > 0 && instArr[0]) {
              const inst = instArr[0];
              portOdp = (inst.port_number !== undefined && inst.port_number !== null) ? String(inst.port_number) : (inst.port ? String(inst.port) : "");
              if (inst.device_id) {
                odp = inst.device_id.code || inst.device_id.name || "";
              }
            }
          }
          if (!odp) odp = customer.odp || customer.odp_name || customer.odp_code || customer.fat || customer.fat_code || customer.fat_name || (customer.customer_id && typeof customer.customer_id === "object" ? (customer.customer_id.odp || customer.customer_id.fat_code || customer.customer_id.fat_name) : "") || "";
          if (!portOdp) portOdp = customer.port_odp || customer.port || customer.fat_port || customer.odp_port || (customer.customer_id && typeof customer.customer_id === "object" ? (customer.customer_id.port_odp || customer.customer_id.port) : "") || "";

          let tglRegistrasi = "";
          if (customer.request_ikr_id && customer.request_ikr_id.registration_date) {
            tglRegistrasi = formatKeWIB(customer.request_ikr_id.registration_date);
          } else if (customer.registration_date) {
            tglRegistrasi = formatKeWIB(customer.registration_date);
          } else if (customer.visit_date) {
            tglRegistrasi = formatKeWIB(customer.visit_date);
          } else if (customer.sales_visit_id && customer.sales_visit_id.visit_date) {
            tglRegistrasi = formatKeWIB(customer.sales_visit_id.visit_date);
          } else if (customer.created_ats) {
            tglRegistrasi = formatKeWIB(customer.created_ats);
          }

          const tglAktivasi = extractInitialActivationDate(customer);
          const officialDoneAt = customer.request_ikr_id?.done_at ? formatKeWIB(customer.request_ikr_id.done_at) : null;

          let extractedSales = "";
          if (customer.sales_id && typeof customer.sales_id === 'object' && customer.sales_id.name) {
            extractedSales = String(customer.sales_id.name).trim();
          } else if (typeof customer.sales_id === 'string' && customer.sales_id.trim()) {
            extractedSales = customer.sales_id.trim();
          } else if (customer.sales_visit_id && customer.sales_visit_id.sales_id) {
            if (typeof customer.sales_visit_id.sales_id === 'object' && customer.sales_visit_id.sales_id.name) {
              extractedSales = String(customer.sales_visit_id.sales_id.name).trim();
            } else if (typeof customer.sales_visit_id.sales_id === 'string') {
              extractedSales = customer.sales_visit_id.sales_id.trim();
            }
          }

          let tanggalBerakhir = "";
          const telatBayarHari = (customer.count_late_payment_days !== undefined && customer.count_late_payment_days !== null && customer.count_late_payment_days !== "") ? Number(customer.count_late_payment_days) : null;

          if (customer.user_ppoe_id && customer.user_ppoe_id.yinet_info) {
            try {
              const yinet = typeof customer.user_ppoe_id.yinet_info === "string" ? JSON.parse(customer.user_ppoe_id.yinet_info) : customer.user_ppoe_id.yinet_info;
              if (yinet?.expired_date) tanggalBerakhir = formatKeWIB(yinet.expired_date);
            } catch (_e) {}
          }
          if (!tanggalBerakhir && customer.ont_id && customer.ont_id.length > 0 && customer.ont_id[0].payload) {
            try {
              const payloadOnt = typeof customer.ont_id[0].payload === "string" ? JSON.parse(customer.ont_id[0].payload) : customer.ont_id[0].payload;
              if (payloadOnt?.expired_date) tanggalBerakhir = formatKeWIB(payloadOnt.expired_date);
            } catch (_e) {}
          }

          const extraInfo = extractPartnerBillingAndDevice(customer);
          if (!tanggalBerakhir && extraInfo.expire_date_bill) {
            tanggalBerakhir = extraInfo.expire_date_bill;
          }

          const rowPayload = {
            id_pelanggan: idPelanggan,
            nama_pelanggan: nama,
            nomor_hp: telepon,
            alamat: alamat,
            catatan: patokan,
            status_ikr: "Sudah",
            status_aktivasi: "Sudah",
            tanggal_registrasi: tglRegistrasi || null,
            tgl_ikr: tglAktivasi || tglRegistrasi || null,
            tgl_aktivasi: tglAktivasi || tglRegistrasi || null,
            official_done_at: officialDoneAt,
            tanggal_berakhir: tanggalBerakhir || null,
            telat_bayar_hari: telatBayarHari,
            nama_paket: extraInfo.nama_paket,
            harga_paket: extraInfo.harga_paket,
            kecepatan_paket: extraInfo.kecepatan_paket,
            masa_berlaku: extraInfo.masa_berlaku,
            tgl_bayar: extraInfo.tgl_bayar,
            tgl_terbit: extraInfo.tgl_terbit,
            tgl_jatuh_tempo: extraInfo.tgl_jatuh_tempo,
            pembayaran_ke: extraInfo.pembayaran_ke,
            status_pembayaran: extraInfo.status_pembayaran,
            no_invoice: extraInfo.no_invoice,
            total_tagihan: extraInfo.total_tagihan,
            lead_sales: extraInfo.lead_sales,
            brand_ont: extraInfo.brand_ont,
            sn_ont: extraInfo.sn_ont,
            pppoe_username: extraInfo.pppoe_username,
            stasiun: stationName,
            odp: odp,
            port_odp: portOdp,
            nama_sales: extractedSales || null,
            updated_at: new Date().toISOString()
          };

          stationRows.push(rowPayload);
          statusCount++;
          grandTotalFetched++;
        }

        console.log(`   ↳ Hal ${page}: ${customers.length} data (Total stasiun: ${statusCount})`);

        if (customers.length < pageSize) {
          hasMore = false;
        } else {
          page++;
          await new Promise(r => setTimeout(r, 200));
        }
      } catch (jsonErr) {
        console.log(`   ↳ JSON Parse Error pada halaman ${page}`);
        hasMore = false;
      }
    }

    if (stationRows.length > 0) {
      const uniqueMap = new Map();
      for (const row of stationRows) {
        uniqueMap.set(row.id_pelanggan, row);
      }
      const dedupedRows = Array.from(uniqueMap.values());

      const CHUNK_SIZE = 400;
      let upsertedCount = 0;

      for (let i = 0; i < dedupedRows.length; i += CHUNK_SIZE) {
        const chunk = dedupedRows.slice(i, i + CHUNK_SIZE);
        const existingMap = await checkExistingInSupabase(chunk.map(r => r.id_pelanggan));
        const rowsExisting = [];
        const rowsNew = [];
        for (const row of chunk) {
          const ex = existingMap.get(row.id_pelanggan) ||
                     existingMap.get(row.id_pelanggan.toUpperCase()) ||
                     existingMap.get(row.id_pelanggan.toLowerCase());
          if (ex) {
            // [!] PELANGGAN LAMA:
            // Jika Starlite API memiliki tanggal resmi `request_ikr_id.done_at` (format YYYY-MM-DD HH:MM:SS WIB),
            // selalu luruskan tgl_aktivasi & tgl_ikr agar 100% seragam dengan Web Partner (Selesai Pada).
            // Jika tidak ada done_at resmi, pertahankan tanggal eksisting di database.
            const hasExistingAkt = ex.tgl_aktivasi && String(ex.tgl_aktivasi).trim() !== "";
            const hasExistingIkr = ex.tgl_ikr && String(ex.tgl_ikr).trim() !== "";
            const officialDoneAt = row.official_done_at || null;
            const safeBackfillDate = officialDoneAt || row.tgl_aktivasi || null;

            const payloadEx = {
              id_pelanggan: row.id_pelanggan,
              status_ikr: "Sudah",
              status_aktivasi: "Sudah",
              wo_dismantle: null,
              tgl_aktivasi: officialDoneAt || (hasExistingAkt ? ex.tgl_aktivasi : safeBackfillDate),
              tgl_ikr: officialDoneAt || (hasExistingIkr ? ex.tgl_ikr : safeBackfillDate),
              tanggal_berakhir: row.tanggal_berakhir || null,
              telat_bayar_hari: (row.telat_bayar_hari !== undefined && row.telat_bayar_hari !== null) ? row.telat_bayar_hari : null,
              nama_paket: row.nama_paket || null,
              harga_paket: row.harga_paket ?? null,
              kecepatan_paket: row.kecepatan_paket || null,
              masa_berlaku: row.masa_berlaku ?? null,
              tgl_bayar: row.tgl_bayar || null,
              tgl_terbit: row.tgl_terbit || null,
              tgl_jatuh_tempo: row.tgl_jatuh_tempo || null,
              pembayaran_ke: row.pembayaran_ke ?? null,
              status_pembayaran: row.status_pembayaran || null,
              no_invoice: row.no_invoice || null,
              total_tagihan: row.total_tagihan ?? null,
              lead_sales: row.lead_sales || null,
              brand_ont: row.brand_ont || null,
              sn_ont: (ex.sn_ont && String(ex.sn_ont).trim() !== "") ? ex.sn_ont : (row.sn_ont || null),
              pppoe_username: row.pppoe_username || null,
              nama_sales: (row.nama_sales && row.nama_sales !== "-" && row.nama_sales !== "Daftar Mandiri") ? row.nama_sales : (ex.nama_sales || null),
              tanggal_registrasi: (!ex.tanggal_registrasi && row.tanggal_registrasi) ? row.tanggal_registrasi : (ex.tanggal_registrasi || null),
              updated_at: new Date().toISOString()
            };
            rowsExisting.push(payloadEx);
          } else {
            // Pelanggan baru murni (belum ada di database)
            const { official_done_at: _omit, ...cleanNewRow } = row;
            rowsNew.push(cleanNewRow);
          }
        }

        if (rowsExisting.length > 0) {
          const ok = await upsertToSupabase(rowsExisting, 'resolution=merge-duplicates');
          if (ok) {
            upsertedCount += rowsExisting.length;
            grandTotalUpserted += rowsExisting.length;
          }
        }
        if (rowsNew.length > 0) {
          const okNew = await upsertToSupabase(rowsNew, 'resolution=ignore-duplicates');
          if (okNew) {
            upsertedCount += rowsNew.length;
            grandTotalUpserted += rowsNew.length;
          }
        }
      }
      console.log(`   💾 Tersimpan ke Supabase: ${upsertedCount} baris data.`);
    }

    stationIndex++;
  }

  // =========================================================================
  // SINKRONISASI PAKET & TAGIHAN PELANGGAN FASUM (/mitra/fasum/active)
  // =========================================================================
  console.log("\n🏛️ Memproses Paket Pelanggan FASUM (/mitra/fasum/active)...");
  let fasumPage = 1;
  let fasumUpdated = 0;
  while (true) {
    try {
      const fRes = await fetch(`https://api-mitra.starliteindonesia.com/mitra/fasum/active?page=${fasumPage}&page_size=10`, {
        headers,
        signal: AbortSignal.timeout(30000)
      });
      if (!fRes.ok) break;
      const fJson = await fRes.json();
      const fItems = fJson?.data || [];
      if (fItems.length === 0) break;

      for (const fItem of fItems) {
        const custObj = (Array.isArray(fItem.fasum_evidence_id) && fItem.fasum_evidence_id[0]?.customer_id)
          || fItem.customer_id
          || null;
        const idPelanggan = String(
          typeof custObj === 'object' ? (custObj?.customer_id || '') : (custObj || '')
        ).trim();
        if (!idPelanggan) continue;

        const extraInfo = extractPartnerBillingAndDevice({
          ...fItem,
          ...(typeof custObj === 'object' ? custObj : {}),
          billing_id: fItem.billing_id || custObj?.billing_id || []
        });
        const fasumDoneAt = fItem.request_ikr_id?.done_at ? formatKeWIB(fItem.request_ikr_id.done_at) : null;
        if (!extraInfo.nama_paket && !extraInfo.expire_date_bill && !fasumDoneAt) continue;

        const patchBody = {
          updated_at: new Date().toISOString()
        };
        if (fasumDoneAt) {
          patchBody.tgl_ikr = fasumDoneAt;
          patchBody.tgl_aktivasi = fasumDoneAt;
        }
        if (extraInfo.nama_paket) patchBody.nama_paket = extraInfo.nama_paket;
        if (extraInfo.harga_paket !== null && extraInfo.harga_paket !== undefined) patchBody.harga_paket = extraInfo.harga_paket;
        if (extraInfo.kecepatan_paket) patchBody.kecepatan_paket = extraInfo.kecepatan_paket;
        if (extraInfo.masa_berlaku !== null && extraInfo.masa_berlaku !== undefined) patchBody.masa_berlaku = extraInfo.masa_berlaku;
        if (extraInfo.tgl_bayar) patchBody.tgl_bayar = extraInfo.tgl_bayar;
        if (extraInfo.tgl_terbit) patchBody.tgl_terbit = extraInfo.tgl_terbit;
        if (extraInfo.tgl_jatuh_tempo) patchBody.tgl_jatuh_tempo = extraInfo.tgl_jatuh_tempo;
        if (extraInfo.expire_date_bill) patchBody.tanggal_berakhir = extraInfo.expire_date_bill;
        if (extraInfo.pembayaran_ke !== null && extraInfo.pembayaran_ke !== undefined) patchBody.pembayaran_ke = extraInfo.pembayaran_ke;
        if (extraInfo.status_pembayaran) patchBody.status_pembayaran = extraInfo.status_pembayaran;
        if (extraInfo.no_invoice) patchBody.no_invoice = extraInfo.no_invoice;
        if (extraInfo.total_tagihan !== null && extraInfo.total_tagihan !== undefined) patchBody.total_tagihan = extraInfo.total_tagihan;

        try {
          const pRes = await fetch(`${SUPABASE_URL}/rest/v1/data_pelanggan?id_pelanggan=eq.${encodeURIComponent(idPelanggan)}`, {
            method: 'PATCH',
            headers: {
              "apikey": SUPABASE_KEY,
              "Authorization": `Bearer ${SUPABASE_KEY}`,
              "Content-Type": "application/json",
              "Prefer": "return=minimal"
            },
            body: JSON.stringify(patchBody)
          });
          if (pRes.ok) fasumUpdated++;
        } catch (_e) {}
      }

      if (fItems.length < 10) break;
      fasumPage++;
      await new Promise(r => setTimeout(r, 150));
    } catch (_err) {
      break;
    }
  }
  console.log(`   💾 Total Pelanggan FASUM diperbarui: ${fasumUpdated} baris data.`);
  grandTotalUpserted += fasumUpdated;

  const durationMin = ((Date.now() - t0) / 60000).toFixed(2);
  console.log("\n=================================================================");
  console.log(`🎉 SINKRONISASI PELANGGAN AKTIF SELESAI DALAM ${durationMin} MENIT!`);
  console.log(`📊 Total Pelanggan Aktif Ditarik  : ${grandTotalFetched}`);
  console.log(`💾 Total Diperbarui di Supabase   : ${grandTotalUpserted}`);
  console.log("=================================================================");
}

main().catch(err => {
  console.error("❌ Fatal Error:", err);
  process.exit(1);
});
