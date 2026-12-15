# Konteks Integrasi API Starlite Partner — Modul Billing, Keuangan & Penagihan (untuk OpScale)

Dokumen ini disiapkan sebagai **konteks siap pakai** untuk workspace **OpScale** agar agent / developer dapat langsung memahami arsitektur, endpoint terverifikasi, parameter filter, struktur payload aktual, serta skenario penggunaan **API Partner Starlite (`api-mitra.starliteindonesia.com`)** khusus domain **keuangan, billing, recurring revenue, komisi mitra, dan penagihan**.

> **Catatan Arsitektur:**
> - **OpsTracker** fokus pada operasional lapangan (registrasi baru, penugasan WO IKR, aktivasi, gangguan/visit, dismantle, gamas OSP).
> - **OpScale** menggunakan endpoint di bawah ini untuk kebutuhan **keuangan, rekonsiliasi invoice, tracking komisi mitra (`one_time_commission` & `rev_commission`), monitoring tagihan jatuh tempo/suspend, dan export data finansial**.

---

## 1. Koneksi, Base URL & Autentikasi

| Item | Nilai |
| :--- | :--- |
| **Base URL Production** | `https://api-mitra.starliteindonesia.com` |
| **Portal Web Referensi** | `https://partner.starliteindonesia.com` |
| **Header Wajib** | `Authorization: Bearer <STARLITE_PARTNER_TOKEN>`<br>`Accept: application/json` |
| **Env Variable Rekomendasi** | `VITE_STARLITE_PARTNER_TOKEN` (frontend/dev proxy) atau `STARLITE_PARTNER_TOKEN` (server / Supabase Edge Function — **disarankan** untuk cron & proteksi token) |
| **Master Partner** | `PT DESNARUM JAYA AKASHA` (`partner_master_id`: `fc7a4a1d-f6d3-4d16-900d-1aa971548ad1`) |
| **CORS / Dev Proxy** | Di Vite dev server, arahkan `/api-mitra` → `https://api-mitra.starliteindonesia.com` (`changeOrigin: true`). Untuk produksi/cron massal, gunakan Supabase Edge Function agar bebas CORS & tidak membebani browser. |

---

## 2. Daftar Endpoint Keuangan, Billing & Penagihan (Terverifikasi `200 OK`)

### A. Billing & Riwayat Invoice (Utama)
| Method | Endpoint | Fungsi Utama |
| :--- | :--- | :--- |
| `GET` | `/mitra/billing` | Buku besar seluruh invoice/tagihan pelanggan (initial & recurring/bulanan), status pembayaran, tanggal settlement, jatuh tempo, transaksi payment gateway, dan nilai komisi paket. |
| `GET` | `/mitra/package` | Master katalog paket internet Starlite (170 paket), termasuk `one_time_commission` dan `rev_commission` per paket. |
| `GET` | `/setting/billing_collection_representative_phone_number` | Nomor telepon PIC penagihan / collection resmi Starlite. |

### B. Pelanggan Aktif, Suspend & Konfirmasi Tagihan
| Method | Endpoint | Fungsi Utama |
| :--- | :--- | :--- |
| `GET` | `/mitra/customer/active` | Daftar pelanggan aktif + filter rentang tanggal aktivasi (`active_start_date`, `active_end_date`), status pembayaran (`payment_status`), dan keterlambatan (`count_late_payment_days`). |
| `GET` | `/mitra/customer/active/count` | Ringkasan angka pelanggan aktif (`total`, `total_active_today`). |
| `GET` | `/mitra/customer/suspend` | Daftar pelanggan jatuh tempo / isolir / siap dismantle (`status=suspend` atau `dismantling`, `payment_status`, `count_late_payment_days`). |
| `POST` | `/mitra/customer/suspend/{id}/bill-conf` | Konfirmasi tagihan pada pelanggan suspend *(endpoint write — verifikasi payload di portal sebelum mengaktifkan di produksi)*. |

### C. Master Data Filter & Export Asinkron
| Method | Endpoint | Fungsi Utama |
| :--- | :--- | :--- |
| `GET` | `/mitra/pop/form` | Daftar 12 stasiun / POP Desnarum beserta pasangan `pop_id`, `sales_partner_id`, dan `ikr_partner_id`. |
| `GET` | `/mitra/sales-partner/form` | Dropdown Mitra Sales per stasiun (`sales_partner_id`). |
| `GET` | `/mitra/master-partner/form` | Dropdown Master Partner. |
| `GET` / `POST` | `/mitra/export` | Riwayat export & request generate file export asinkron (`status`, `pop_id[]`). |

---

## 3. Detail Skema & Query Parameter

### 3.1 `GET /mitra/billing`

**Query Parameters yang Didukung:**
- `page` (default `1`) & `page_size` (mis. `10`, `25`, `50`, `100`)
- `sort_order`: `DESC` | `ASC`
- `search`: Cari berdasarkan ID Pelanggan (mis. `DX106`), nama, atau nomor invoice (`INV-...`)
- `payment_status`: `settle` (lunas) | `pending` (belum bayar)
- `settlement_date_start` & `settlement_date_end`: Filter rentang tanggal bayar (`YYYY-MM-DD`) — **cocok untuk rekap omzet/komisi harian & bulanan**
- `due_date_start` & `due_date_end`: Filter rentang tanggal jatuh tempo (`YYYY-MM-DD`) — **cocok untuk proyeksi penagihan & follow-up**
- `trial_status`: `trial` | `regular`
- `package_id[]`: Filter berdasarkan ID paket (dari `/mitra/package`)

**Contoh Response Aktual (`payment_status=settle`):**
```json
{
  "statusCode": 200,
  "count": 89700,
  "data": [
    {
      "id": "13b10713b559c731fc44872ef92c2535",
      "billing_date": "2026-12-12",
      "due_date": "2026-12-15",
      "amount": 100000,
      "billing_period": "DEC2026",
      "billing_invoice": "INV-WEV-1226161711",
      "billing_number": 8,
      "type": "billing",
      "is_active": true,
      "billing_code": "ZLBRXI",
      "remarks": null,
      "expire_date": "2027-01-14",
      "payment_status": "settle",
      "settlement_date": "2026-12-15",
      "status_trial": "regular",
      "customer_id": {
        "id": "44a6ecf0f49aefaed950203e725b0059",
        "customer_id": "DX106",
        "name": "Yuni",
        "phone_number": "6283812803867",
        "address": "Kantor Kelurahan Kebondalem, Gringsing, Rowogebang 53154, JT, Indonesia",
        "status": "active",
        "frame_pool_name": "ring3"
      },
      "regional_package_id": {
        "id": "2c95bf62f09f5280d26580d26af3a4b9",
        "price": 100000,
        "discount": 0,
        "speed_up_to": "200 Mbps",
        "duration": 30
      },
      "package_id": {
        "id": "f542887a2024e88e7c11b35183a2efd6",
        "name": "Starlite Reguler",
        "radius_group": "WEAVE-Paket 200Mbps Starlite",
        "type": "reguler",
        "one_time_commission": 35000,
        "rev_commission": 20000
      },
      "transaction_id": [
        {
          "id": "...",
          "payment_status": "settle",
          "trx_code": "TRX-...",
          "total": 100000,
          "tax": 0,
          "penalty_fee": 0,
          "grand_total": 105000,
          "additional_fee": 5000,
          "settlement_date": "2026-12-15",
          "payment_gateway": "...",
          "payment_method": "..."
        }
      ]
    }
  ]
}
```

**Catatan Penting Field `/mitra/billing`:**
- `type`: `"initial"` = tagihan perdana (aktivasi baru), `"billing"` = tagihan perpanjangan bulanan (recurring).
- `status_trial`: `"trial"` (biasanya `amount: 0`, gratis bulan pertama) vs `"regular"` (berbayar). **Selalu filter `status_trial === 'regular'` atau `amount > 0`** saat menghitung realisasi omzet/komisi!
- `billing_number`: Urutan bulan ke-`n` pelanggan berlangganan (mis. `1` = perdana, `8` = bulan ke-8).
- `package_id.one_time_commission` & `package_id.rev_commission`: Nilai komisi mitra langsung tersedia di payload!
  - Tagihan awal (`type === 'initial'` / `billing_number === 1`) → acuan `one_time_commission`.
  - Tagihan recurring (`type === 'billing'` & `status_trial === 'regular'` & `payment_status === 'settle'`) → acuan `rev_commission`.
- **Volume Data**: Total record sangat besar (~89.700+ baris). **Jangan pernah tarik semua tanpa filter tanggal!** Selalu wajibkan filter `settlement_date_start/end` atau `due_date_start/end` (mis. per hari / per bulan) atau `search=<customer_id>` untuk lookup satuan.

---

### 3.2 `GET /mitra/package`

**Contoh Response Aktual (170 item sekaligus):**
```json
{
  "statusCode": 200,
  "data": [
    {
      "id": "d65f74f56795530d24f77d1e0882ca2b",
      "name": "15-HOME FLEX",
      "radius_group": "HANDAYANI-15-HOME FLEX",
      "rate_limit": "30m/30m 0/0 0/0 0/0 8 25m/25m",
      "type": "reguler",
      "one_time_commission": 35000,
      "rev_commission": 27750
    }
  ]
}
```
- **Penggunaan di OpScale**:
  - Dropdown filter `package_id[]` pada halaman Rekap Billing / Rekonsiliasi Komisi.
  - Referensi master tarif komisi (`one_time_commission` & `rev_commission`) per jenis paket.
  - Dapat di-cache di memori / database (jarang berubah).

---

### 3.3 `GET /mitra/pop/form` (Mapping Stasiun / POP Desnarum)

**Contoh Response Aktual (12 POP):**
```json
{
  "statusCode": 200,
  "data": [
    {
      "sales_partner_id": 22,
      "sales_partner_name": "DESNARUM JAYA AKASHA_GROBOGAN_ST-SULUR",
      "ikr_partner_id": "7161f596-6834-42b8-a947-3aaf9628ea41",
      "ikr_partner_name": " DESNARUM JAYA AKASHA_GROBOGAN_ST-SULUR",
      "id": "cc1401ad0d5e5287d67c040703eaf26d1896efa30054cab21c002893ed890a71503ab6c6e02dfe226ba30501af077501",
      "name": "SULUR"
    }
  ]
}
```
- **Catatan**: Perhatikan `ikr_partner_name` kadang memiliki spasi di depan (`" DESNARUM..."`) → selalu `.trim()`.
- Gunakan `sales_partner_id` untuk memfilter `/mitra/customer/active` atau `/mitra/customer/suspend` per stasiun, dan `id` (`pop_id`) untuk `/mitra/export`.

---

## 4. Ide Fitur Utama untuk OpScale

1. **Dashboard Realisasi Pembayaran & Komisi (Recurring Revenue)**
   - Tarik `GET /mitra/billing?payment_status=settle&settlement_date_start=YYYY-MM-01&settlement_date_end=YYYY-MM-DD&sort_order=DESC`.
   - Kelompokkan berdasarkan `status_trial` (`regular` vs `trial`), `type` (`initial` vs `billing`), dan `package_id.name`.
   - Hitung otomatis:
     - **Total Tagihan Lunas (`SUM(amount)`)**
     - **Estimasi Recurring Commission (`SUM(package_id.rev_commission)`)**
     - **Estimasi One-Time Commission (`SUM(package_id.one_time_commission)`)**
2. **Monitoring Jatuh Tempo & Aging Penagihan**
   - Kombinasikan `GET /mitra/billing?payment_status=pending&due_date_start=...&due_date_end=...` dengan `GET /mitra/customer/suspend?status=suspend` (menggunakan `count_late_payment_days`) untuk daftar prioritas follow-up penagihan (H-3, H0, H+1 s/d H+7, pra-dismantle).
3. **Riwayat Invoice per Pelanggan**
   - Panggil `GET /mitra/billing?search=<ID_PELANGGAN>&sort_order=DESC` untuk menampilkan timeline lengkap seluruh invoice pelanggan dari bulan ke-1 hingga bulan berjalan (nomor invoice, periode, tanggal bayar, metode bayar, status lunas/pending).
4. **Rekonsiliasi Pelanggan Aktif vs Pembayaran pada Rentang Tanggal**
   - Pelanggan baru aktif pada rentang tertentu → `GET /mitra/customer/active?active_start_date=...&active_end_date=...`.
   - Pembayaran masuk pada rentang tertentu → `GET /mitra/billing?payment_status=settle&settlement_date_start=...&settlement_date_end=...`.

---

## 5. Catatan Teknis & Best Practices (Pelajaran dari OpsTracker)

1. **Pagination Dinamis**: Beberapa endpoint Starlite mengabaikan `page_size=100` dan membatasi respons ke 10 atau 20 item per halaman. Selalu hitung `totalPages = Math.ceil(json.count / actualItemsReturned)` atau hentikan loop ketika `items.length === 0`.
2. **Zona Waktu (WIB / UTC+7)**: Format tanggal API Starlite menggunakan `YYYY-MM-DD` (atau ISO UTC untuk `created`/`updated`). Gunakan zona waktu `Asia/Jakarta` saat membentuk filter tanggal harian/bulanan.
3. **Jangan Tarik Full Tanpa Filter di Browser**: Khusus `/mitra/billing` (~89.700+ baris), selalu pakai filter rentang tanggal (maks. 1 bulan per tarikan) atau jalankan sinkronisasi periodik lewat **Supabase Edge Function + `pg_cron`** agar browser tetap ringan dan cepat.
4. **Keamanan Token**: Simpan `STARLITE_PARTNER_TOKEN` di environment variable / Supabase Secrets, jangan hardcode di repository publik.

