-- ============================================================================
-- MIGRASI: Tambah kolom petugas_email & petugas_nik pada tabel data_pelanggan
-- Digunakan untuk pencocokan unik capaian WO petugas dari OpsTracker Mobile
-- (menggantikan ketergantungan pada @username Telegram secara bertahap).
-- ============================================================================

ALTER TABLE public.data_pelanggan
  ADD COLUMN IF NOT EXISTS petugas_email TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS petugas_nik TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_data_pelanggan_petugas_email
  ON public.data_pelanggan (petugas_email);

CREATE INDEX IF NOT EXISTS idx_data_pelanggan_petugas_nik
  ON public.data_pelanggan (petugas_nik);

