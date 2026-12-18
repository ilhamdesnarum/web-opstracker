-- =========================================================================
-- PROTEKSI DATABASE: JANGAN TIMPA STATUS 'Dismantled' KE 'Ready To Dismantle' / 'Suspend'
-- Opsional: jalankan di Supabase SQL Editor untuk mencegah skrip eksternal
-- atau browser lama membalikkan status 'Dismantled' kembali ke 'Ready To Dismantle'.
-- =========================================================================

CREATE OR REPLACE FUNCTION public.guard_dismantled_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF LOWER(TRIM(COALESCE(OLD.status_aktivasi, ''))) = 'dismantled'
     AND LOWER(TRIM(COALESCE(NEW.status_aktivasi, ''))) IN ('ready to dismantle', 'dismantling', 'suspend')
     AND (
       NULLIF(TRIM(COALESCE(OLD.foto_dismantle, '')), '') IS NULL
       OR NULLIF(TRIM(COALESCE(NEW.foto_dismantle, '')), '') IS NOT NULL
     )
  THEN
    NEW.status_aktivasi := OLD.status_aktivasi;
    NEW.wo_dismantle := NULL;
    NEW.tanggal_dismantle := COALESCE(NEW.tanggal_dismantle, OLD.tanggal_dismantle);
    NEW.reason_dismantle := COALESCE(NULLIF(TRIM(COALESCE(NEW.reason_dismantle, '')), ''), OLD.reason_dismantle);
    NEW.petugas_dismantle := COALESCE(NULLIF(TRIM(COALESCE(NEW.petugas_dismantle, '')), ''), OLD.petugas_dismantle);
    NEW.foto_dismantle := COALESCE(NULLIF(TRIM(COALESCE(NEW.foto_dismantle, '')), ''), OLD.foto_dismantle);
    NEW.port_odp := COALESCE(OLD.port_odp, NEW.port_odp);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_dismantled_status ON public.data_pelanggan;
CREATE TRIGGER trg_guard_dismantled_status
BEFORE UPDATE ON public.data_pelanggan
FOR EACH ROW
EXECUTE FUNCTION public.guard_dismantled_status();
