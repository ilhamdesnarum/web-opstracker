-- =========================================================================
-- RPC READ-ONLY ANALITIK UNTUK OPSTRACKER AI (`run_readonly_ops_query`)
-- Hanya boleh dipanggil oleh Edge Function (service_role).
-- Keamanan berlapis:
-- 1. Hanya SELECT / WITH ... SELECT (1 statement, tanpa komentar/multi-query)
-- 2. Blokir total DDL/DML & fungsi sistem berbahaya
-- 3. Blokir tabel aplikasi lain/sensitif (users, billing_snapshots, auth, cron)
-- 4. Blokir kolom sensitif (password, harga_paket, total_tagihan, omzet, dll.)
-- 5. Transaksi READ ONLY, timeout 5 detik, batas maksimal 200 baris
-- =========================================================================

-- Helper normalisasi tanggal campuran OpsTracker (YYYY-MM-DD*, DD/MM/YYYY*, DD/MM/YY*)
CREATE OR REPLACE FUNCTION public.ops_parse_date(raw text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v text;
  m text[];
  y int;
  mo int;
  d int;
BEGIN
  IF raw IS NULL THEN RETURN NULL; END IF;
  v := TRIM(raw);
  IF v = '' THEN RETURN NULL; END IF;

  -- ISO dengan timezone Z atau +HH:MM -> konversi ke Asia/Jakarta (WIB)
  IF v ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$' THEN
    BEGIN
      RETURN (v::timestamptz AT TIME ZONE 'Asia/Jakarta')::date;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  -- YYYY-MM-DD atau YYYY/MM/DD (dengan atau tanpa jam)
  m := REGEXP_MATCH(v, '^(\d{4})[-/](\d{1,2})[-/](\d{1,2})');
  IF m IS NOT NULL THEN
    y := m[1]::int; mo := m[2]::int; d := m[3]::int;
    IF mo BETWEEN 1 AND 12 AND d BETWEEN 1 AND 31 THEN
      BEGIN RETURN make_date(y, mo, d); EXCEPTION WHEN OTHERS THEN RETURN NULL; END;
    END IF;
  END IF;

  -- DD/MM/YYYY atau DD-MM-YYYY
  m := REGEXP_MATCH(v, '^(\d{1,2})[-/](\d{1,2})[-/](\d{4})');
  IF m IS NOT NULL THEN
    d := m[1]::int; mo := m[2]::int; y := m[3]::int;
    IF mo BETWEEN 1 AND 12 AND d BETWEEN 1 AND 31 THEN
      BEGIN RETURN make_date(y, mo, d); EXCEPTION WHEN OTHERS THEN RETURN NULL; END;
    END IF;
  END IF;

  -- DD/MM/YY atau DD-MM-YY (mis. '01/12/26, 12.00')
  m := REGEXP_MATCH(v, '^(\d{1,2})[-/](\d{1,2})[-/](\d{2})(?:\D|$)');
  IF m IS NOT NULL THEN
    d := m[1]::int; mo := m[2]::int; y := 2000 + m[3]::int;
    IF mo BETWEEN 1 AND 12 AND d BETWEEN 1 AND 31 THEN
      BEGIN RETURN make_date(y, mo, d); EXCEPTION WHEN OTHERS THEN RETURN NULL; END;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Helper normalisasi nama stasiun (hapus prefix ST- & seragamkan Semarang Tawang)
CREATE OR REPLACE FUNCTION public.ops_norm_station(raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v text;
BEGIN
  v := TRIM(COALESCE(raw, ''));
  IF v = '' THEN RETURN 'Tanpa Stasiun'; END IF;
  v := REGEXP_REPLACE(v, '^ST-\s*', '', 'i');
  IF LOWER(v) = 'tawang' THEN RETURN 'Semarang Tawang'; END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.run_readonly_ops_query(sql_query text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
  v_upper text;
  v_result jsonb;
BEGIN
  IF sql_query IS NULL OR TRIM(BOTH E' \t\r\n' FROM sql_query) = '' THEN
    RAISE EXCEPTION 'Query SQL tidak boleh kosong.';
  END IF;

  -- Hapus spasi/newline luar dan maksimal 1 titik koma di paling akhir
  v_clean := REGEXP_REPLACE(TRIM(BOTH E' \t\r\n' FROM sql_query), ';\s*$', '');
  v_upper := UPPER(v_clean);

  -- 1. Wajib mulai dengan SELECT atau WITH
  IF NOT (v_upper ~ '^(SELECT|WITH)\s+') THEN
    RAISE EXCEPTION 'Hanya query SELECT read-only yang diizinkan.';
  END IF;

  -- 2. Tolak multi-statement dan komentar SQL
  IF POSITION(';' IN v_clean) > 0 OR POSITION('--' IN v_clean) > 0 OR POSITION('/*' IN v_clean) > 0 THEN
    RAISE EXCEPTION 'Multi-statement dan komentar SQL tidak diizinkan.';
  END IF;

  -- 3. Tolak seluruh kata kunci tulis/DDL/admin/file/network (tetap izinkan fungsi string SELECT seperti REPLACE)
  IF v_upper ~ '\m(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|DO|LOCK|VACUUM|ANALYZE|REINDEX|CLUSTER|SET_CONFIG|PG_READ_FILE|PG_LS_DIR|PG_STAT_FILE|LO_IMPORT|LO_EXPORT|DBLINK|HTTP_POST|HTTP_GET)\M' THEN
    RAISE EXCEPTION 'Operasi modifikasi atau administratif tidak diizinkan.';
  END IF;

  -- 4. Tolak akses schema/tabel sensitif atau milik aplikasi lain
  IF v_upper ~ '\m(AUTH|STORAGE|VAULT|CRON|REALTIME|SUPABASE_FUNCTIONS|PG_CATALOG|INFORMATION_SCHEMA|PG_SHADOW|PG_ROLES|PG_AUTHID|USERS|STARLITE_BILLING_SNAPSHOTS)\M' THEN
    RAISE EXCEPTION 'Akses ke tabel atau schema tersebut tidak diizinkan.';
  END IF;

  -- 5. Tolak kolom sensitif (password & data keuangan/harga/omzet)
  IF v_upper ~ '\m(PASSWORD|PASS|TOKEN|SECRET|API_KEY|HARGA_PAKET|TOTAL_TAGIHAN|GRAND_TOTAL|HARGA|OMZET|REVENUE|ARPU|KOMISI|COMMISSION)\M' THEN
    RAISE EXCEPTION 'Akses ke kolom password atau data keuangan tidak diizinkan.';
  END IF;

  -- 6. Jalankan dalam mode read-only & timeout 5 detik, batasi maks 200 baris
  PERFORM set_config('statement_timeout', '5000', true);
  PERFORM set_config('default_transaction_read_only', 'on', true);

  EXECUTE FORMAT(
    'SELECT COALESCE(jsonb_agg(row_to_json(q)), ''[]''::jsonb) FROM (SELECT * FROM (%s) AS _sub LIMIT 200) AS q',
    v_clean
  ) INTO v_result;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

-- Cabut akses dari browser (anon & authenticated); hanya service_role yang boleh memanggil
REVOKE ALL ON FUNCTION public.run_readonly_ops_query(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_readonly_ops_query(text) FROM anon;
REVOKE ALL ON FUNCTION public.run_readonly_ops_query(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.run_readonly_ops_query(text) TO service_role;
