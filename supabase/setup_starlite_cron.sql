-- =========================================================================
-- SETUP PG_CRON + PG_NET: SINKRONISASI OTOMATIS STARLITE -> SUPABASE
-- Jalankan di Supabase SQL Editor setelah Edge Function
-- `sync-starlite-customers` di-deploy dan secret `STARLITE_PARTNER_TOKEN` diset.
-- =========================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Hapus jadwal lama jika sudah pernah dibuat (idempotent)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'sync-starlite-new-customers') then
    perform cron.unschedule('sync-starlite-new-customers');
  end if;
  if exists (select 1 from cron.job where jobname = 'sync-starlite-suspend-customers') then
    perform cron.unschedule('sync-starlite-suspend-customers');
  end if;
end $$;

-- 1. Tarik pelanggan baru & update status WO/pembayaran tiap 3 menit
--    pada jam operasional 07:00 - 22:59 WIB (00:00 - 15:59 UTC)
select cron.schedule(
  'sync-starlite-new-customers',
  '*/3 0-15 * * *',
  $$
  select net.http_post(
    url := 'https://jtmferyskpbnacluyafs.supabase.co/functions/v1/sync-starlite-customers',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce(
        nullif(current_setting('app.settings.service_role_key', true), ''),
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp0bWZlcnlza3BibmFjbHV5YWZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxMTkxNjksImV4cCI6MjEwMjY5NTE2OX0.QCtYEUipE1wBBQ7hy1wbNu2L7T7P5v4pKqkVEu221Jw'
      )
    ),
    body := '{"mode":"new"}'::jsonb
  );
  $$
);

-- 2. Sinkronisasi Suspend <-> Aktif tiap 10 menit
--    pada jam operasional 07:00 - 22:59 WIB (00:00 - 15:59 UTC)
select cron.schedule(
  'sync-starlite-suspend-customers',
  '*/10 0-15 * * *',
  $$
  select net.http_post(
    url := 'https://jtmferyskpbnacluyafs.supabase.co/functions/v1/sync-starlite-customers',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce(
        nullif(current_setting('app.settings.service_role_key', true), ''),
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp0bWZlcnlza3BibmFjbHV5YWZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxMTkxNjksImV4cCI6MjEwMjY5NTE2OX0.QCtYEUipE1wBBQ7hy1wbNu2L7T7P5v4pKqkVEu221Jw'
      )
    ),
    body := '{"mode":"suspend"}'::jsonb
  );
  $$
);

-- Cek daftar cron aktif:
-- select jobid, jobname, schedule, active from cron.job;
