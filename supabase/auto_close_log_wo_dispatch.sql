-- ============================================================================
-- AUTO-CLOSE SINKRONISASI log_visit & data_pelanggan -> log_wo_dispatch
-- ============================================================================
-- Mencegah baris log_wo_dispatch nyangkut di status DISPATCHED / ON PROGRESS
-- ketika tiket visit sudah selesai/dibatalkan di log_visit atau pelanggan
-- sudah berstatus AKTIF / DISMANTLED di data_pelanggan (termasuk dari sync
-- Partner maupun update manual).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_log_visit_to_wo_dispatch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text := UPPER(TRIM(COALESCE(NEW.status_visit, '')));
  v_id text := UPPER(TRIM(COALESCE(NEW.id_pelanggan, '')));
BEGIN
  IF v_id = '' THEN
    RETURN NEW;
  END IF;

  IF v_status IN ('DONE', 'SELESAI', 'CLOSED', 'CLOSE') THEN
    UPDATE public.log_wo_dispatch
    SET
      status_wo = 'DONE',
      tindakan = COALESCE(NULLIF(TRIM(tindakan), ''), NULLIF(TRIM(NEW.perbaikan), ''), 'Selesai (sinkron log_visit)'),
      material = COALESCE(NULLIF(TRIM(material), ''), NULLIF(TRIM(NEW.used_materials), '')),
      waktu_close = COALESCE(waktu_close, NOW()),
      updated_at = NOW()
    WHERE UPPER(TRIM(COALESCE(id_pelanggan, ''))) = v_id
      AND UPPER(TRIM(COALESCE(tipe_wo, ''))) = 'VISIT'
      AND UPPER(TRIM(COALESCE(status_wo, ''))) IN ('DISPATCHED', 'ON PROGRESS');

  ELSIF v_status IN ('CANCEL', 'CANCELLED', 'BATAL') THEN
    UPDATE public.log_wo_dispatch
    SET
      status_wo = 'CANCELLED',
      waktu_close = COALESCE(waktu_close, NOW()),
      updated_at = NOW()
    WHERE UPPER(TRIM(COALESCE(id_pelanggan, ''))) = v_id
      AND UPPER(TRIM(COALESCE(tipe_wo, ''))) = 'VISIT'
      AND UPPER(TRIM(COALESCE(status_wo, ''))) IN ('DISPATCHED', 'ON PROGRESS');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_log_visit_to_wo_dispatch ON public.log_visit;
CREATE TRIGGER trg_sync_log_visit_to_wo_dispatch
AFTER INSERT OR UPDATE OF status_visit, perbaikan, used_materials ON public.log_visit
FOR EACH ROW
EXECUTE FUNCTION public.sync_log_visit_to_wo_dispatch();

CREATE OR REPLACE FUNCTION public.sync_pelanggan_to_wo_dispatch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_new_akt text := UPPER(TRIM(COALESCE(NEW.status_aktivasi, '')));
  v_old_akt text := UPPER(TRIM(COALESCE(OLD.status_aktivasi, '')));
  v_id text := UPPER(TRIM(COALESCE(NEW.id_pelanggan, '')));
BEGIN
  IF v_id = '' OR v_new_akt = v_old_akt THEN
    RETURN NEW;
  END IF;

  IF v_new_akt IN ('AKTIF', 'SUDAH') THEN
    UPDATE public.log_wo_dispatch
    SET
      status_wo = 'DONE',
      tindakan = COALESCE(NULLIF(TRIM(tindakan), ''), 'Aktif (sinkron data_pelanggan)'),
      waktu_close = COALESCE(waktu_close, NOW()),
      updated_at = NOW()
    WHERE UPPER(TRIM(COALESCE(id_pelanggan, ''))) = v_id
      AND UPPER(TRIM(COALESCE(tipe_wo, ''))) IN ('AKTIVASI', 'IKR', 'IKR & AKTIVASI')
      AND UPPER(TRIM(COALESCE(status_wo, ''))) IN ('DISPATCHED', 'ON PROGRESS');

  ELSIF v_new_akt IN ('DISMANTLED', 'DISMANTLE') THEN
    UPDATE public.log_wo_dispatch
    SET
      status_wo = 'DONE',
      tindakan = COALESCE(NULLIF(TRIM(tindakan), ''), 'Dismantled (sinkron data_pelanggan)'),
      waktu_close = COALESCE(waktu_close, NOW()),
      updated_at = NOW()
    WHERE UPPER(TRIM(COALESCE(id_pelanggan, ''))) = v_id
      AND UPPER(TRIM(COALESCE(tipe_wo, ''))) = 'DISMANTLE'
      AND UPPER(TRIM(COALESCE(status_wo, ''))) IN ('DISPATCHED', 'ON PROGRESS');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_pelanggan_to_wo_dispatch ON public.data_pelanggan;
CREATE TRIGGER trg_sync_pelanggan_to_wo_dispatch
AFTER UPDATE OF status_aktivasi ON public.data_pelanggan
FOR EACH ROW
EXECUTE FUNCTION public.sync_pelanggan_to_wo_dispatch();

