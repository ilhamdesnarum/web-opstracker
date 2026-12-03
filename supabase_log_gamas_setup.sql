-- =========================================================================
-- SETUP TABEL ARCHIVE & LIVE SYNC: public.log_gamas (Monitoring Gamas / OSP)
-- =========================================================================
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor -> Run.
-- Tabel ini menyimpan riwayat & status live tiket Gangguan Massal (OSP)
-- sebagai sumber data terstruktur (grounding) untuk Agentic AI & Analitik.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.log_gamas (
  ticket_number TEXT PRIMARY KEY,
  partner_ticket_id TEXT,
  status TEXT,
  raw_status TEXT,
  last_status TEXT,
  priority TEXT,
  task TEXT,
  station_name TEXT,
  station_code TEXT,
  partner_name TEXT,
  province TEXT,
  city TEXT,
  olt_name TEXT,
  olt_brand TEXT,
  ip_olt TEXT,
  vlan_inet TEXT,
  vlan_mgnt TEXT,
  notes TEXT,
  customer_impacted INTEGER DEFAULT 0,
  affected_customers JSONB DEFAULT '[]'::jsonb,
  affected_customer_ids TEXT[] DEFAULT '{}',
  pic_noc TEXT,
  lead_name TEXT,
  lead_phone TEXT,
  teknisi_name TEXT,
  teknisi_phone TEXT,
  canceled_by_user TEXT,
  check_damage TEXT,
  action TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  finish_at TIMESTAMPTZ,
  duration_hours NUMERIC,
  is_sla_breached BOOLEAN DEFAULT FALSE,
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index untuk query cepat berdasarkan status, stasiun, waktu, dan ID pelanggan terdampak
CREATE INDEX IF NOT EXISTS idx_log_gamas_status ON public.log_gamas (status);
CREATE INDEX IF NOT EXISTS idx_log_gamas_station ON public.log_gamas (station_name);
CREATE INDEX IF NOT EXISTS idx_log_gamas_created_at ON public.log_gamas (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_log_gamas_affected_ids ON public.log_gamas USING GIN (affected_customer_ids);

-- Aktifkan RLS + Policy agar Web App (anon/authenticated) bisa membaca & sinkronisasi upsert
ALTER TABLE public.log_gamas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read log_gamas for anon and auth" ON public.log_gamas;
CREATE POLICY "Allow read log_gamas for anon and auth"
  ON public.log_gamas
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert log_gamas for anon and auth" ON public.log_gamas;
CREATE POLICY "Allow insert log_gamas for anon and auth"
  ON public.log_gamas
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update log_gamas for anon and auth" ON public.log_gamas;
CREATE POLICY "Allow update log_gamas for anon and auth"
  ON public.log_gamas
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

