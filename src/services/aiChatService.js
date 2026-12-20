// =========================================================================
// SERVICE: OPSTRACKER AI LIVE CHAT & MEMORI TIM
// =========================================================================
// Menghubungkan widget Floating Live Chat ke Supabase Edge Function
// `opstracker-ai-chat` (Gemini API + akses database OpsTracker, ProjectHub,
// Starlite API) serta mengelola tabel `ai_chat_sessions` (messages JSONB)
// dan `ai_knowledge_memory`.
// =========================================================================

import { supabase, SUPABASE_URL, SUPABASE_KEY } from '../supabaseClient';

export async function sendAiChatMessage({
  message,
  history = [],
  user = null,
  activeTab = '',
  pageContext = null
}) {
  const url = `${SUPABASE_URL}/functions/v1/opstracker-ai-chat`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message,
      history: (history || []).slice(-14).map(m => ({
        role: m.role,
        content: m.content
      })),
      user: user ? {
        username: user.username || '',
        name: user.name || user.nama_lengkap || user.username || '',
        role: user.role || '',
        sektor: user.sektor || '',
        stasiun: user.stasiun || user.area_kerja || ''
      } : null,
      activeTab,
      ...(pageContext ? { pageContext } : {})
    }),
    signal: AbortSignal.timeout(60000)
  });

  if (res.status === 404) {
    const err = new Error('Edge Function `opstracker-ai-chat` belum di-deploy di Supabase Dashboard.');
    err.code = 'EDGE_NOT_DEPLOYED';
    throw err;
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success) {
    const err = new Error(json?.error || `Gagal menghubungi OpsTracker AI (HTTP ${res.status})`);
    if (String(err.message).includes('GEMINI_API_KEY')) err.code = 'MISSING_GEMINI_KEY';
    throw err;
  }

  return {
    reply: json.reply,
    toolsUsed: Array.isArray(json.toolsUsed) ? json.toolsUsed : [],
    modelUsed: json.modelUsed || '',
    documents: Array.isArray(json.documents) ? json.documents : [],
    charts: Array.isArray(json.charts) ? json.charts : []
  };
}

// ── SESI & HISTORI CHAT (Supabase — 1 sesi = 1 baris JSONB) ──
export async function listAiChatSessions(username) {
  if (!username) return { success: true, data: [] };
  const { data, error } = await supabase
    .from('ai_chat_sessions')
    .select('id,username,display_name,title,active_tab,messages,created_at,updated_at')
    .eq('username', username)
    .order('updated_at', { ascending: false })
    .limit(30);

  if (error) return { success: false, error: error.message, data: [] };
  return { success: true, data: data || [] };
}

export async function loadAiChatMessages(sessionId) {
  if (!sessionId) return { success: true, data: [] };
  const { data, error } = await supabase
    .from('ai_chat_sessions')
    .select('messages')
    .eq('id', sessionId)
    .maybeSingle();

  if (error) return { success: false, error: error.message, data: [] };
  const msgs = Array.isArray(data?.messages) ? data.messages : [];
  return { success: true, data: msgs };
}

export async function createAiChatSession({ username, displayName, title, activeTab = '', messages = [] }) {
  const cleanMessages = (messages || []).slice(-60).map(m => ({
    id: m.id || `msg_${Date.now()}`,
    role: m.role,
    content: m.content,
    tools_used: Array.isArray(m.toolsUsed) ? m.toolsUsed : (Array.isArray(m.tools_used) ? m.tools_used : []),
    ...(Array.isArray(m.documents) && m.documents.length > 0 ? { documents: m.documents } : {}),
    ...(Array.isArray(m.charts) && m.charts.length > 0 ? { charts: m.charts } : {}),
    created_at: m.created_at || new Date().toISOString()
  }));

  const { data, error } = await supabase
    .from('ai_chat_sessions')
    .insert([{
      username: username || 'user',
      display_name: displayName || username || 'User',
      title: String(title || 'Obrolan Baru').slice(0, 80),
      active_tab: activeTab || '',
      messages: cleanMessages
    }])
    .select()
    .single();

  if (error) return { success: false, error: error.message, data: null };
  return { success: true, data };
}

export async function syncAiChatSessionMessages({ sessionId, messages = [] }) {
  if (!sessionId) return { success: false };
  const cleanMessages = (messages || []).slice(-60).map(m => ({
    id: m.id || `msg_${Date.now()}`,
    role: m.role,
    content: m.content,
    tools_used: Array.isArray(m.toolsUsed) ? m.toolsUsed : (Array.isArray(m.tools_used) ? m.tools_used : []),
    ...(Array.isArray(m.documents) && m.documents.length > 0 ? { documents: m.documents } : {}),
    ...(Array.isArray(m.charts) && m.charts.length > 0 ? { charts: m.charts } : {}),
    created_at: m.created_at || new Date().toISOString()
  }));

  const { error } = await supabase
    .from('ai_chat_sessions')
    .update({
      messages: cleanMessages,
      updated_at: new Date().toISOString()
    })
    .eq('id', sessionId);

  return { success: !error, error: error?.message };
}

export async function deleteAiChatSession(sessionId) {
  if (!sessionId) return { success: false };
  const { error } = await supabase
    .from('ai_chat_sessions')
    .delete()
    .eq('id', sessionId);
  return { success: !error, error: error?.message };
}

// ── MEMORI PENGETAHUAN TIM (Training Bersama Karyawan) ──
export async function listAiKnowledgeMemories() {
  const { data, error } = await supabase
    .from('ai_knowledge_memory')
    .select('id,category,stasiun,title,content,taught_by,taught_by_role,status,created_at,updated_at')
    .eq('status', 'active')
    .order('updated_at', { ascending: false })
    .limit(100);

  if (error) return { success: false, error: error.message, data: [] };
  return { success: true, data: data || [] };
}

export async function addAiKnowledgeMemory({ category = 'Operasional', stasiun = 'Global', title, content, taughtBy, taughtByRole }) {
  const { data, error } = await supabase
    .from('ai_knowledge_memory')
    .insert([{
      category,
      stasiun: stasiun || 'Global',
      title: String(title || '').trim(),
      content: String(content || '').trim(),
      taught_by: taughtBy || 'Tim Desnarum',
      taught_by_role: taughtByRole || 'User',
      status: 'active',
      updated_at: new Date().toISOString()
    }])
    .select()
    .single();

  if (error) return { success: false, error: error.message, data: null };
  return { success: true, data };
}

export async function archiveAiKnowledgeMemory(id) {
  if (!id) return { success: false };
  const { error } = await supabase
    .from('ai_knowledge_memory')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', id);
  return { success: !error, error: error?.message };
}

