-- =========================================================================
-- MIGRASI KOLOM INFORMASI TAGIHAN, PAKET & PERANGKAT (public.data_pelanggan)
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor sebelum menjalankan
-- sinkronisasi Tagihan & Paket.
-- =========================================================================

ALTER TABLE public.data_pelanggan
  -- Informasi Paket
  ADD COLUMN IF NOT EXISTS nama_paket text,
  ADD COLUMN IF NOT EXISTS harga_paket numeric,
  ADD COLUMN IF NOT EXISTS kecepatan_paket text,
  ADD COLUMN IF NOT EXISTS masa_berlaku integer,

  -- Informasi Tagihan
  ADD COLUMN IF NOT EXISTS tgl_bayar text,
  ADD COLUMN IF NOT EXISTS tgl_terbit text,
  ADD COLUMN IF NOT EXISTS tgl_jatuh_tempo text,
  ADD COLUMN IF NOT EXISTS pembayaran_ke integer,
  ADD COLUMN IF NOT EXISTS status_pembayaran text,
  ADD COLUMN IF NOT EXISTS no_invoice text,
  ADD COLUMN IF NOT EXISTS total_tagihan numeric,

  -- Informasi Tambahan Sales & Perangkat
  ADD COLUMN IF NOT EXISTS lead_sales text,
  ADD COLUMN IF NOT EXISTS brand_ont text,
  ADD COLUMN IF NOT EXISTS pppoe_username text;

-- Index opsional untuk query filter status pembayaran / nama paket (termasuk untuk AI Agent)
CREATE INDEX IF NOT EXISTS idx_data_pelanggan_status_pembayaran
  ON public.data_pelanggan (status_pembayaran);

CREATE INDEX IF NOT EXISTS idx_data_pelanggan_nama_paket
  ON public.data_pelanggan (nama_paket);

