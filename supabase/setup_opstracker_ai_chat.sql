-- ============================================================================
-- SETUP TABEL AI LIVE CHAT & MEMORI OPERASIONAL TIM (OPSTRACKER AI)
-- Jalankan di SQL Editor Supabase OpsTracker (https://supabase.com/dashboard)
-- ============================================================================

-- 1. Tabel Memori Pengetahuan Operasional Bersama (Bisa diajari oleh karyawan)
CREATE TABLE IF NOT EXISTS public.ai_knowledge_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL DEFAULT 'Operasional',
  stasiun TEXT DEFAULT 'Global',
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  taught_by TEXT DEFAULT 'Tim Desnarum',
  taught_by_role TEXT DEFAULT 'User',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_memory_status ON public.ai_knowledge_memory (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_memory_stasiun ON public.ai_knowledge_memory (stasiun);

-- 2. Tabel Sesi Percakapan AI per User (1 sesi = 1 baris dengan kolom messages JSONB)
CREATE TABLE IF NOT EXISTS public.ai_chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL,
  display_name TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT 'Obrolan Baru',
  active_tab TEXT DEFAULT '',
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrasi aman bila tabel ai_chat_sessions versi lama sudah ada
ALTER TABLE public.ai_chat_sessions
  ADD COLUMN IF NOT EXISTS messages JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_user ON public.ai_chat_sessions (username, updated_at DESC);

-- Pindahkan pesan lama dari ai_chat_messages (jika masih ada) ke ai_chat_sessions.messages lalu bersihkan tabel lama
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ai_chat_messages'
  ) THEN
    UPDATE public.ai_chat_sessions s
    SET messages = COALESCE(sub.msgs, '[]'::jsonb)
    FROM (
      SELECT
        session_id,
        jsonb_agg(
          jsonb_build_object(
            'id', id,
            'role', role,
            'content', content,
            'tools_used', COALESCE(tools_used, '[]'::jsonb),
            'created_at', created_at
          )
          ORDER BY created_at ASC
        ) AS msgs
      FROM public.ai_chat_messages
      GROUP BY session_id
    ) sub
    WHERE s.id = sub.session_id
      AND (s.messages IS NULL OR s.messages = '[]'::jsonb);

    DROP TABLE IF EXISTS public.ai_chat_messages;
  END IF;
END $$;

-- Aktifkan RLS dengan policy terbuka untuk client anon & authenticated OpsTracker
ALTER TABLE public.ai_knowledge_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_chat_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on ai_knowledge_memory" ON public.ai_knowledge_memory;
CREATE POLICY "Allow all on ai_knowledge_memory"
  ON public.ai_knowledge_memory
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all on ai_chat_sessions" ON public.ai_chat_sessions;
CREATE POLICY "Allow all on ai_chat_sessions"
  ON public.ai_chat_sessions
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

