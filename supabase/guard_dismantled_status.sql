-- =========================================================================
-- PROTEKSI DATABASE `data_pelanggan`:
-- 1. Jangan timpa status 'Dismantled' kembali ke 'Ready To Dismantle' / 'Suspend'
-- 2. Pertahankan `status_ikr = 'Sudah'` untuk semua pelanggan pernah aktif
--    (Aktif / Sudah / Suspend / Ready To Dismantle / Dismantling / Dismantled)
-- =========================================================================

CREATE OR REPLACE FUNCTION public.guard_dismantled_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_new_akt text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND LOWER(TRIM(COALESCE(OLD.status_aktivasi, ''))) = 'dismantled'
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

  -- Pelanggan pernah aktif wajib memiliki status_ikr = 'Sudah'
  v_new_akt := UPPER(TRIM(COALESCE(NEW.status_aktivasi, '')));
  IF v_new_akt IN ('AKTIF', 'SUDAH', 'SUSPEND', 'READY TO DISMANTLE', 'DISMANTLING', 'DISMANTLED', 'DISMANTLE')
     OR v_new_akt LIKE '%READY%'
  THEN
    NEW.status_ikr := 'Sudah';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_dismantled_status ON public.data_pelanggan;
CREATE TRIGGER trg_guard_dismantled_status
BEFORE INSERT OR UPDATE ON public.data_pelanggan
FOR EACH ROW
EXECUTE FUNCTION public.guard_dismantled_status();
