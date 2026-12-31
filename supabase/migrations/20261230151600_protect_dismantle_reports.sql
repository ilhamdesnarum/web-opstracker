-- Keep dispatch metadata out of completed dismantle reports.
CREATE TABLE public.dismantle_report_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_pelanggan text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  operation text NOT NULL,
  actor_id uuid,
  actor_role text,
  old_report jsonb,
  new_report jsonb NOT NULL
);
ALTER TABLE public.dismantle_report_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dismantle_report_audit FROM anon, authenticated;

CREATE FUNCTION public.protect_dismantle_report()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  old_completed boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_completed := upper(trim(coalesce(OLD.status_aktivasi, ''))) IN ('DISMANTLED', 'DISMANTLE')
      OR nullif(trim(coalesce(OLD.foto_dismantle, '')), '') NOT IN ('-', 'null');
    -- A pending/suspend sync must not rewrite an already completed field report.
    IF old_completed AND upper(trim(coalesce(NEW.status_aktivasi, ''))) IN
      ('READY TO DISMANTLE', 'DISMANTLING', 'SUSPEND') THEN
      NEW.status_aktivasi := OLD.status_aktivasi;
      NEW.reason_dismantle := OLD.reason_dismantle;
      NEW.tanggal_dismantle := OLD.tanggal_dismantle;
      NEW.petugas_dismantle := OLD.petugas_dismantle;
      NEW.foto_dismantle := OLD.foto_dismantle;
      NEW.wo_dismantle := OLD.wo_dismantle;
      RETURN NEW;
    END IF;
    -- Missing fields in a stale client payload must not erase a completed report.
    IF old_completed AND upper(trim(coalesce(NEW.status_aktivasi, ''))) IN ('DISMANTLED', 'DISMANTLE') THEN
      NEW.reason_dismantle := coalesce(nullif(trim(NEW.reason_dismantle), ''), OLD.reason_dismantle);
      NEW.tanggal_dismantle := coalesce(NEW.tanggal_dismantle, OLD.tanggal_dismantle);
      NEW.petugas_dismantle := coalesce(nullif(trim(NEW.petugas_dismantle), ''), OLD.petugas_dismantle);
      NEW.foto_dismantle := coalesce(nullif(nullif(trim(NEW.foto_dismantle), ''), '-'), OLD.foto_dismantle);
    END IF;
    -- Existing historical metadata is left intact until explicitly repaired.
    IF NEW.reason_dismantle IS NOT DISTINCT FROM OLD.reason_dismantle THEN
      RETURN NEW;
    END IF;
  END IF;
  IF coalesce(NEW.reason_dismantle, '') ~* '\[WO\s+DISMANTLE\]' THEN
    RAISE EXCEPTION 'Metadata WO wajib disimpan di wo_dismantle, bukan reason_dismantle'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER aaa_protect_dismantle_report
BEFORE INSERT OR UPDATE ON public.data_pelanggan
FOR EACH ROW EXECUTE FUNCTION public.protect_dismantle_report();

CREATE FUNCTION public.audit_dismantle_report_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  previous_report jsonb;
  next_report jsonb;
BEGIN
  next_report := jsonb_build_object('status_aktivasi', NEW.status_aktivasi,
    'reason_dismantle', NEW.reason_dismantle, 'tanggal_dismantle', NEW.tanggal_dismantle,
    'petugas_dismantle', NEW.petugas_dismantle, 'foto_dismantle', NEW.foto_dismantle,
    'wo_dismantle', NEW.wo_dismantle);
  IF TG_OP = 'UPDATE' THEN
    previous_report := jsonb_build_object('status_aktivasi', OLD.status_aktivasi,
      'reason_dismantle', OLD.reason_dismantle, 'tanggal_dismantle', OLD.tanggal_dismantle,
      'petugas_dismantle', OLD.petugas_dismantle, 'foto_dismantle', OLD.foto_dismantle,
      'wo_dismantle', OLD.wo_dismantle);
  END IF;
  IF previous_report IS NOT DISTINCT FROM next_report THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.reason_dismantle IS NULL AND NEW.tanggal_dismantle IS NULL
    AND NEW.petugas_dismantle IS NULL AND NEW.foto_dismantle IS NULL AND NEW.wo_dismantle IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND
    (previous_report - 'status_aktivasi') IS NOT DISTINCT FROM (next_report - 'status_aktivasi') THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.dismantle_report_audit
    (id_pelanggan, operation, actor_id, actor_role, old_report, new_report)
  VALUES (NEW.id_pelanggan, TG_OP, auth.uid(), auth.role(), previous_report, next_report);
  RETURN NEW;
END;
$$;
CREATE TRIGGER audit_dismantle_report_changes
AFTER INSERT OR UPDATE ON public.data_pelanggan
FOR EACH ROW EXECUTE FUNCTION public.audit_dismantle_report_changes();
REVOKE ALL ON FUNCTION public.protect_dismantle_report() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.audit_dismantle_report_changes() FROM PUBLIC;
