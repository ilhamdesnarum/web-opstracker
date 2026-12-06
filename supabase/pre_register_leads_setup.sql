-- ============================================================================
-- TABEL: public.pre_register_leads
-- Menyimpan data pelanggan hasil upload Excel pada halaman Pre-Register
-- agar status & remarks dapat diperbarui secara berkala di database Supabase.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pre_register_leads (
  id BIGSERIAL PRIMARY KEY,
  lead_key TEXT UNIQUE NOT NULL,

  -- 21 Kolom sesuai header file Excel
  nama_mitra TEXT DEFAULT '',
  nama TEXT DEFAULT '',
  no_hp TEXT DEFAULT '',
  email TEXT DEFAULT '',
  alamat TEXT DEFAULT '',
  kode_pos TEXT DEFAULT '',
  rt TEXT DEFAULT '',
  rw TEXT DEFAULT '',
  kelurahan_desa TEXT DEFAULT '',
  kecamatan TEXT DEFAULT '',
  kab_kota TEXT DEFAULT '',
  provinsi TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  status_coverage TEXT DEFAULT '',
  created_at_excel TEXT DEFAULT '',
  payment_status TEXT DEFAULT '',
  acquisition_channel TEXT DEFAULT '',
  referral_code TEXT DEFAULT '',
  status TEXT DEFAULT '',
  remarks TEXT DEFAULT '',

  -- Metadata sinkronisasi & audit
  source_file TEXT DEFAULT '',
  uploaded_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pre_register_leads_no_hp ON public.pre_register_leads (no_hp);
CREATE INDEX IF NOT EXISTS idx_pre_register_leads_kab_kota ON public.pre_register_leads (kab_kota);
CREATE INDEX IF NOT EXISTS idx_pre_register_leads_status ON public.pre_register_leads (status);

-- Aktifkan RLS dengan akses untuk client OpsTracker (anon & authenticated)
ALTER TABLE public.pre_register_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all operations for anon and authenticated" ON public.pre_register_leads;
CREATE POLICY "Allow all operations for anon and authenticated"
  ON public.pre_register_leads
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

