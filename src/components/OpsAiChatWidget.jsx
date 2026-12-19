import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MessageSquare,
  X,
  Send,
  Plus,
  Maximize2,
  Minimize2,
  Loader2,
  AlertCircle,
  FileText,
  FileSpreadsheet,
  Download,
  Copy,
  Check
} from 'lucide-react';
import {
  sendAiChatMessage,
  listAiChatSessions,
  createAiChatSession,
  syncAiChatSessionMessages
} from '../services/aiChatService';

const DEFAULT_PROMPTS = [
  { label: 'Briefing hari ini', prompt: 'Buatkan briefing operasional OpsTracker hari ini per 3 sektor, gamas, visit open, dan BAST partner' },
  { label: 'BAST Partner hari ini', prompt: 'Cek BAST Aktivasi Web Partner hari ini dan sinkronisasinya dengan OpsTracker' },
  { label: 'Tiket visit & gamas', prompt: 'Tiket visit & gamas yang masih open sekarang' },
  { label: 'Cek status ID...', prompt: 'Cek status ID ', prefill: true }
];

const TAB_QUICK_PROMPTS = {
  performansi: [
    { label: 'PO vs HP Aktual', prompt: 'Rekap PO Release & HP Aktual per stasiun' },
    { label: 'Rata-rata aktivasi sektor', prompt: 'Hitung rata-rata aktivasi harian per sektor bulan ini' },
    { label: 'Gap RFS terbesar', prompt: 'Stasiun dengan gap RFS tertinggi saat ini' },
    { label: 'Evaluasi stasiun...', prompt: 'Evaluasi performa untuk stasiun ', prefill: true }
  ],
  database: [
    { label: 'Cek status ID...', prompt: 'Cek status ID ', prefill: true },
    { label: 'BAST Partner hari ini', prompt: 'Cek BAST Aktivasi Web Partner hari ini dan selisihnya dengan OpsTracker' },
    { label: 'Suspend & masa aktif', prompt: 'Cek jumlah pelanggan suspend dan daftar pelanggan yang segera habis masa aktifnya minggu ini' },
    { label: 'Siap dismantle', prompt: 'Rekap pelanggan Ready to Dismantle per stasiun' }
  ],
  okupansi: [
    { label: 'ODP port penuh', prompt: 'Cek ODP yang port-nya sudah penuh' },
    { label: 'ODP banyak kosong', prompt: 'Cek ODP yang masih banyak port kosong untuk jualan' },
    { label: 'Cek coverage koordinat...', prompt: 'Cek coverage ODP terdekat dari koordinat ', prefill: true },
    { label: 'Cek ODP stasiun...', prompt: 'Cek okupansi ODP untuk stasiun ', prefill: true }
  ],
  coverage: [
    { label: 'Cek coverage koordinat...', prompt: 'Cek coverage ODP terdekat dari koordinat ', prefill: true },
    { label: 'ODP port penuh', prompt: 'Cek ODP yang port-nya sudah penuh' },
    { label: 'ODP banyak kosong', prompt: 'Cek ODP yang masih banyak port kosong untuk jualan' },
    { label: 'Rekap Pre-Register', prompt: 'Ringkasan leads Pre-Register berdasarkan status coverage dan kecamatan terbanyak' }
  ],
  gangguan: [
    { label: 'Tiket open saat ini', prompt: 'Tiket visit & gamas yang masih open sekarang' },
    { label: 'Histori Gamas & MTTR', prompt: 'Analisa histori Gamas: OLT paling sering gamas dan rata-rata durasi perbaikannya' },
    { label: 'Draft follow-up IKR', prompt: 'Buatkan format chat follow-up singkat ke teknisi IKR untuk tiket open' },
    { label: 'Cek ID gangguan...', prompt: 'Cek riwayat gangguan pelanggan ID ', prefill: true }
  ],
  gamas: [
    { label: 'Gamas aktif saat ini', prompt: 'Daftar tiket Gamas/OSP yang sedang aktif sekarang' },
    { label: 'OLT paling sering gamas', prompt: 'Analisa histori log gamas: OLT dan stasiun mana yang paling sering gamas beserta rata-rata durasi?' },
    { label: 'Teknisi terdekat...', prompt: 'Cari teknisi terdekat dari koordinat ', prefill: true },
    { label: 'Rekap gangguan massal', prompt: 'Tampilkan rekap gangguan massal terbaru' }
  ],
  team: [
    { label: 'Struktur & performa sektor', prompt: 'Tampilkan struktur SPV, TL, dan performa Monitoring Tim per sektor hari ini' },
    { label: 'Rata-rata aktivasi sektor', prompt: 'Hitung rata-rata aktivasi harian per sektor bulan ini' },
    { label: 'Tim aktif lapangan', prompt: 'Cek kesiapan dan area kerja tim teknisi yang aktif di lapangan hari ini' },
    { label: 'Cek petugas...', prompt: 'Cek data petugas ', prefill: true }
  ],
  'pre-register': [
    { label: 'Ringkasan Pre-Register', prompt: 'Ringkasan seluruh leads Pre-Register berdasarkan status, coverage, dan kecamatan terbanyak' },
    { label: 'Leads belum diproses', prompt: 'Tampilkan daftar leads Pre-Register terbaru yang belum diproses' },
    { label: 'Cek coverage koordinat...', prompt: 'Cek coverage ODP terdekat dari koordinat ', prefill: true },
    { label: 'Cari leads wilayah...', prompt: 'Cari leads Pre-Register di wilayah ', prefill: true }
  ],
  'user-management': [
    { label: 'Audit aktivitas hari ini', prompt: 'Ringkasan audit log aktivitas pengguna di OpsTracker hari ini' },
    { label: 'Daftar user OpsTracker', prompt: 'Tampilkan daftar akun user OpsTracker beserta role dan sektornya' },
    { label: 'Cari log perubahan...', prompt: 'Cari audit log perubahan untuk ', prefill: true },
    { label: 'Cek petugas...', prompt: 'Cek data petugas ', prefill: true }
  ]
};

function getQuickPrompts(activeTab) {
  const tab = String(activeTab || '').toLowerCase();
  if (tab === 'work-order' || tab === 'peta-pelanggan' || tab === 'aidece') {
    return TAB_QUICK_PROMPTS.database;
  }
  return TAB_QUICK_PROMPTS[tab] || DEFAULT_PROMPTS;
}

function renderStyledText(text) {
  const regex = /(\*\*\*(?!\s)[^*\n]+?(?<!\s)\*\*\*|\*\*(?!\s)(?:[^*\n]|\*(?!\*))+?(?<!\s)\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;
  const parts = String(text || '').split(regex);
  return parts.map((part, idx) => {
    if (part.startsWith('***') && part.endsWith('***') && part.length > 6) {
      return (
        <strong key={idx} className="font-bold italic text-slate-900">
          {renderStyledText(part.slice(3, -3))}
        </strong>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {renderStyledText(part.slice(2, -2))}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
      return (
        <em key={idx} className="italic text-slate-500">
          {renderStyledText(part.slice(1, -1))}
        </em>
      );
    }
    // Bersihkan sisa bintang markdown yatim (mis. *** atau ** yang tidak berpasangan) tanpa mengganggu perkalian spasi "2 * 3"
    const cleaned = part.replace(/\*{2,3}/g, '');
    return <React.Fragment key={idx}>{cleaned}</React.Fragment>;
  });
}

function renderInlineMarkdown(text) {
  const codeParts = String(text || '').split(/(`[^`]+`)/g);
  return codeParts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{renderStyledText(part)}</React.Fragment>;
  });
}

function MarkdownMessage({ content }) {
  const lines = String(content || '').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Garis pemisah markdown (--- / ***)
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    if (line.trim().startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|') && lines[i + 1].includes('-')) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      const parseCells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const headers = parseCells(tableLines[0]);
      const rows = tableLines.slice(2).map(parseCells);
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
    if (listMatch) {
      const items = [];
      const baseIndent = listMatch[1].length;
      const ordered = /^\d+\./.test(listMatch[2]);
      const start = ordered ? Math.max(1, parseInt(listMatch[2], 10) || 1) : 1;
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
        if (!m) break;
        const indent = m[1].length;
        const isOrd = /^\d+\./.test(m[2]);
        // Indented child item attaches as a sub-bullet of the parent item instead of continuing parent numbering
        if (indent > baseIndent && items.length > 0) {
          items[items.length - 1].subItems.push(m[3]);
          i++;
          continue;
        }
        if (indent === baseIndent && isOrd !== ordered) break;
        items.push({ text: m[3], subItems: [] });
        i++;
      }
      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }

    const headingMatch = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      blocks.push({ type: 'heading', level: headingMatch[1].length, text: headingMatch[2] });
      i++;
      continue;
    }

    if (line.trim() === '') {
      blocks.push({ type: 'space' });
      i++;
      continue;
    }

    blocks.push({ type: 'paragraph', text: line });
    i++;
  }

  return (
    <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-700 break-words">
      {blocks.map((b, idx) => {
        if (b.type === 'space') return <div key={idx} className="h-0.5" />;
        if (b.type === 'hr') return <hr key={idx} className="my-2.5 border-slate-200/80" />;
        if (b.type === 'heading') {
          return (
            <div
              key={idx}
              className={`text-slate-900 pt-1 ${
                (b.level || 3) >= 4 ? 'font-semibold text-[12.5px]' : 'font-bold text-[13px]'
              }`}
            >
              {renderInlineMarkdown(b.text)}
            </div>
          );
        }
        if (b.type === 'list') {
          const Tag = b.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={idx}
              start={b.ordered && b.start > 1 ? b.start : undefined}
              className={`pl-4 space-y-1 ${b.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {b.items.map((item, j) => (
                <li key={j}>
                  <div>{renderInlineMarkdown(item.text)}</div>
                  {item.subItems.length > 0 && (
                    <ul className="pl-3.5 mt-0.5 space-y-0.5 list-disc text-[11.5px] text-slate-600">
                      {item.subItems.map((sub, k) => (
                        <li key={k}>{renderInlineMarkdown(sub)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </Tag>
          );
        }
        if (b.type === 'table') {
          return (
            <div key={idx} className="overflow-x-auto my-1.5 rounded-lg border border-slate-200">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold">
                  <tr>
                    {b.headers.map((h, hIdx) => (
                      <th key={hIdx} className="px-2 py-1.5 border-b border-slate-200 whitespace-nowrap">
                        {renderInlineMarkdown(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {b.rows.map((r, rIdx) => (
                    <tr key={rIdx}>
                      {r.map((cell, cIdx) => (
                        <td key={cIdx} className="px-2 py-1 text-slate-700">
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(b.text)}</p>;
      })}
    </div>
  );
}

function messageHasMarkdownTable(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].includes('|') && /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())) {
      return true;
    }
  }
  return false;
}

function AiDocumentCard({ docSpec }) {
  const [busyFormat, setBusyFormat] = useState('');
  const [doneFormat, setDoneFormat] = useState('');

  const format = String(docSpec?.format || 'pdf').toLowerCase();
  const hasTable =
    Number(docSpec?.table_count) > 0 ||
    (Array.isArray(docSpec?.sections) && docSpec.sections.some((s) => s?.table?.headers?.length > 0));
  const showPdf = format === 'pdf' || format === 'both' || format === 'xlsx';
  const showExcel = format === 'xlsx' || format === 'both' || hasTable;

  const sectionCount = Array.isArray(docSpec?.sections) ? docSpec.sections.length : 0;
  const metaLabel = [
    docSpec?.period || '',
    sectionCount > 0 ? `${sectionCount} bagian` : '',
    hasTable ? 'termasuk tabel' : ''
  ]
    .filter(Boolean)
    .join(' · ');

  const triggerDownload = async (targetFmt) => {
    if (busyFormat) return;
    setBusyFormat(targetFmt);
    try {
      const mod = await import('../utils/aiReportExporter');
      if (targetFmt === 'xlsx') {
        mod.downloadAiExcelReport(docSpec);
      } else {
        mod.downloadAiPdfReport(docSpec);
      }
      setDoneFormat(targetFmt);
      setTimeout(() => setDoneFormat(''), 1800);
    } catch (err) {
      console.error('Gagal mengekspor dokumen AI:', err);
    } finally {
      setBusyFormat('');
    }
  };

  return (
    <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50/90 p-2.5">
      <div className="flex items-start gap-2.5">
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
            format === 'xlsx'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {format === 'xlsx' ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-slate-900 leading-snug break-words">
            {docSpec?.title || 'Laporan Operasional Starlite'}
          </div>
          {metaLabel && (
            <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">{metaLabel}</div>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {showPdf && (
          <button
            type="button"
            disabled={Boolean(busyFormat)}
            onClick={() => triggerDownload('pdf')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              format !== 'xlsx'
                ? 'bg-[#1B3A8A] hover:bg-[#163073] text-white'
                : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
            }`}
          >
            {busyFormat === 'pdf' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : doneFormat === 'pdf' ? (
              <Check size={12} />
            ) : (
              <Download size={12} />
            )}
            <span>{doneFormat === 'pdf' ? 'PDF Tersimpan' : 'Unduh PDF'}</span>
          </button>
        )}

        {showExcel && (
          <button
            type="button"
            disabled={Boolean(busyFormat)}
            onClick={() => triggerDownload('xlsx')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              format === 'xlsx'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            {busyFormat === 'xlsx' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : doneFormat === 'xlsx' ? (
              <Check size={12} />
            ) : (
              <FileSpreadsheet size={12} />
            )}
            <span>{doneFormat === 'xlsx' ? 'Excel Tersimpan' : 'Unduh Excel'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function AssistantExportBar({ content }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState('');
  const hasTable = messageHasMarkdownTable(content);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(String(content || ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Abaikan jika clipboard diblokir browser
    }
  };

  const handleQuickExport = async (fmt) => {
    if (busy) return;
    setBusy(fmt);
    try {
      const mod = await import('../utils/aiReportExporter');
      const spec = mod.parseMarkdownToDocSpec(content, 'Laporan OpsTracker AI');
      if (fmt === 'xlsx') {
        mod.downloadAiExcelReport(spec);
      } else {
        mod.downloadAiPdfReport(spec);
      }
    } catch (err) {
      console.error('Gagal ekspor cepat:', err);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center gap-1.5 flex-wrap">
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
        title="Salin teks laporan"
      >
        {copied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
        <span>{copied ? 'Tersalin' : 'Salin'}</span>
      </button>

      <button
        type="button"
        disabled={Boolean(busy)}
        onClick={() => handleQuickExport('pdf')}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-60"
        title="Ekspor jawaban ini ke PDF"
      >
        {busy === 'pdf' ? <Loader2 size={11} className="animate-spin" /> : <FileText size={11} />}
        <span>PDF</span>
      </button>

      {hasTable && (
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => handleQuickExport('xlsx')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer disabled:opacity-60"
          title="Ekspor tabel jawaban ini ke Excel"
        >
          {busy === 'xlsx' ? <Loader2 size={11} className="animate-spin" /> : <FileSpreadsheet size={11} />}
          <span>Excel</span>
        </button>
      )}
    </div>
  );
}

export default function OpsAiChatWidget({ currentUser = null, activeTab = '', pageContext = null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasLoadedLatest, setHasLoadedLatest] = useState(false);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const username = currentUser?.username || 'user';
  const displayName = currentUser?.name || currentUser?.nama_lengkap || currentUser?.username || 'Tim Desnarum';

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  }, []);

  // Muat sesi percakapan terakhir di latar belakang saat pertama kali dibuka
  useEffect(() => {
    if (!isOpen) return;
    setTimeout(() => inputRef.current?.focus(), 100);
    if (hasLoadedLatest) return;

    let cancelled = false;
    setHasLoadedLatest(true);
    listAiChatSessions(username)
      .then((res) => {
        if (cancelled || !res?.success || !res.data?.length) return;
        const latest = res.data[0];
        const msgs = Array.isArray(latest.messages) ? latest.messages : [];
        if (msgs.length > 0) {
          setSessionId(latest.id);
          setMessages(
            msgs.map((m, idx) => ({
              id: m.id || `hist_${idx}`,
              role: m.role,
              content: m.content,
              documents: Array.isArray(m.documents) ? m.documents : []
            }))
          );
        }
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, [isOpen, hasLoadedLatest, username]);

  useEffect(() => {
    if (isOpen) scrollToBottom();
  }, [messages, isOpen, scrollToBottom]);

  // Tutup panel chat dengan tombol Escape sesuai aksesibilitas keyboard
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Auto-resize tinggi textarea agar nyaman mengetik pertanyaan panjang
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 56), 160);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 160 ? 'auto' : 'hidden';
  }, [inputText, isOpen]);

  const handleNewChat = () => {
    setSessionId(null);
    setMessages([]);
    setErrorBanner('');
    setTimeout(() => inputRef.current?.focus(), 80);
  };

  const handleSend = async (overrideText = null) => {
    const text = String(overrideText !== null ? overrideText : inputText).trim();
    if (!text || isSending) return;

    if (overrideText === null) setInputText('');
    setErrorBanner('');

    const nowIso = new Date().toISOString();
    const userMsg = {
      id: `local_u_${Date.now()}`,
      role: 'user',
      content: text,
      created_at: nowIso
    };

    const historySnapshot = messages;
    setMessages(prev => [...prev, userMsg]);
    setIsSending(true);
    scrollToBottom();

    try {
      // Buat sesi secara paralel agar tidak menunda pengiriman pertanyaan ke AI
      const sessionPromise = sessionId
        ? Promise.resolve(sessionId)
        : createAiChatSession({
            username,
            displayName,
            title: text.slice(0, 70),
            activeTab,
            messages: [userMsg]
          })
            .then((created) => {
              if (created?.success && created.data?.id) {
                setSessionId(created.data.id);
                return created.data.id;
              }
              return null;
            })
            .catch(() => null);

      const aiRes = await sendAiChatMessage({
        message: text,
        history: historySnapshot,
        user: currentUser,
        activeTab,
        pageContext
      });

      const assistantMsg = {
        id: `local_a_${Date.now()}`,
        role: 'assistant',
        content: aiRes.reply,
        tools_used: aiRes.toolsUsed || [],
        documents: Array.isArray(aiRes.documents) ? aiRes.documents : [],
        created_at: new Date().toISOString()
      };

      const nextMessages = [...historySnapshot, userMsg, assistantMsg];
      setMessages(prev => [...prev, assistantMsg]);

      // Simpan seluruh percakapan sesi ke 1 baris JSONB di latar belakang
      sessionPromise.then(async (activeSessionId) => {
        if (!activeSessionId) return;
        await syncAiChatSessionMessages({
          sessionId: activeSessionId,
          messages: nextMessages
        });
      }).catch(() => {});
    } catch (err) {
      setErrorBanner(err?.message || 'Gagal menghubungi asisten AI.');
    } finally {
      setIsSending(false);
      scrollToBottom();
    }
  };

  return (
    <div className="fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-[9990] flex flex-col items-end">
      {isOpen && (
        <div
          role="dialog"
          aria-label="OpsTracker AI Live Chat"
          className={`mb-3 bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
            isExpanded
              ? 'w-[92vw] sm:w-[680px] h-[82vh]'
              : 'w-[calc(100vw-24px)] sm:w-[440px] h-[560px] max-h-[calc(100vh-100px)]'
          }`}
        >
          {/* HEADER RINGKAS */}
          <div className="px-4 py-3 bg-[#1B3A8A] border-b border-[#172F73] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#2554C7] border border-white/20 flex items-center justify-center shrink-0">
                <MessageSquare size={15} className="text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold tracking-tight truncate">OpsTracker AI</h3>
                <p className="text-[10.5px] text-blue-100 truncate">Asisten Operasional Starlite</p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleNewChat}
                title="Obrolan Baru"
                className="p-1.5 rounded-lg hover:bg-white/15 text-blue-100 hover:text-white transition-colors cursor-pointer"
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                title={isExpanded ? 'Perkecil' : 'Perbesar'}
                className="hidden sm:inline-flex p-1.5 rounded-lg hover:bg-white/15 text-blue-100 hover:text-white transition-colors cursor-pointer"
              >
                {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Tutup"
                className="p-1.5 rounded-lg hover:bg-white/15 text-blue-100 hover:text-white transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {errorBanner && (
            <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-start justify-between gap-2 shrink-0">
              <div className="flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <span className="leading-snug">{errorBanner}</span>
              </div>
              <button type="button" onClick={() => setErrorBanner('')} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                <X size={13} />
              </button>
            </div>
          )}

          {/* AREA PESAN CHAT */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col justify-between py-2">
                <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 w-fit max-w-[88%] shadow-2xs">
                  <p className="text-[12.5px] text-slate-700 leading-relaxed">
                    Halo <strong className="text-slate-900">{displayName}</strong>, ada yang bisa dibantu?
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-3">
                  {getQuickPrompts(activeTab).map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        if (item.prefill) {
                          setInputText(item.prompt);
                          setTimeout(() => {
                            const el = inputRef.current;
                            if (el) {
                              el.focus();
                              el.setSelectionRange(item.prompt.length, item.prompt.length);
                            }
                          }, 20);
                        } else {
                          handleSend(item.prompt);
                        }
                      }}
                      className={`text-left px-3 py-1.5 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                        item.prefill
                          ? 'bg-[#F5F8FF] border-dashed border-[#2554C7]/45 text-[#1B3A8A] hover:bg-[#EBF1FF] hover:border-[#2554C7]'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-[#EFF4FF] hover:border-[#2554C7]/40 hover:text-[#1B3A8A]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 ${
                      m.role === 'user'
                        ? 'bg-[#EBF1FF] text-[#1B3A8A] border border-[#C7D8FC] rounded-br-sm text-[12.5px] font-medium leading-relaxed shadow-2xs'
                        : 'bg-white border border-slate-200/90 text-slate-800 rounded-bl-sm shadow-2xs'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <div className="whitespace-pre-wrap break-words">{m.content}</div>
                    ) : (
                      <>
                        <MarkdownMessage content={m.content} />
                        {Array.isArray(m.documents) && m.documents.length > 0 && (
                          <div className="space-y-1.5">
                            {m.documents.map((docItem, dIdx) => (
                              <AiDocumentCard key={docItem?.id || `doc_${dIdx}`} docSpec={docItem} />
                            ))}
                          </div>
                        )}
                        {(!Array.isArray(m.documents) || m.documents.length === 0) &&
                          (String(m.content || '').length >= 260 || messageHasMarkdownTable(m.content)) && (
                            <AssistantExportBar content={m.content} />
                          )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}

            {isSending && (
              <div className="flex justify-start">
                <div
                  className="bg-white border border-slate-200/90 rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1.5 shadow-2xs"
                  aria-label="Sedang mengetik"
                >
                  <span className="w-2 h-2 rounded-full bg-[#2554C7]/75 animate-bounce [animation-duration:900ms] [animation-delay:-240ms]" />
                  <span className="w-2 h-2 rounded-full bg-[#2554C7]/75 animate-bounce [animation-duration:900ms] [animation-delay:-120ms]" />
                  <span className="w-2 h-2 rounded-full bg-[#2554C7]/75 animate-bounce [animation-duration:900ms]" />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* INPUT PESAN */}
          <div className="p-3 bg-white border-t border-slate-200 shrink-0">
            <div className="flex items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 focus-within:border-[#2554C7] focus-within:bg-white transition-colors">
              <textarea
                ref={inputRef}
                rows={2}
                spellCheck={false}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Tulis pertanyaan... (Shift+Enter untuk baris baru)"
                className="flex-1 bg-transparent px-2.5 py-1.5 text-[13px] leading-relaxed text-slate-800 placeholder:text-slate-500 outline-none resize-none min-h-[56px] max-h-40"
              />
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={isSending || !inputText.trim()}
                className="p-2.5 rounded-lg bg-[#2554C7] hover:bg-[#1E44A6] disabled:bg-slate-300 text-white transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                title="Kirim"
              >
                {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOMBOL FLOATING LIVE CHAT */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#1B3A8A] hover:bg-[#2554C7] text-white border border-[#172F73] shadow-lg shadow-slate-900/15 active:scale-95 transition-all cursor-pointer"
        title="Buka Live Chat"
      >
        {isOpen ? <X size={16} /> : <MessageSquare size={16} />}
        <span className="text-xs font-bold tracking-tight">
          {isOpen ? 'Tutup' : 'Live Chat'}
        </span>
      </button>
    </div>
  );
}
