// Client-side PDF & Excel report exporter for OpsTracker AI
// Loaded lazily via dynamic import() so initial bundle stays lean.

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import XLSX from 'xlsx-js-style';

function getWibTimestampLabel() {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date()) + ' WIB'
    );
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ') + ' WIB';
  }
}

function getWibDateStamp() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function sanitizeTextForDocument(raw) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw);
  // Strip inline markdown formatting
  s = s
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?)]|$)/g, '$1$2');
  // Normalize typographic punctuation to clean ASCII/Latin-1 safe characters
  s = s
    .replace(/[\u2014\u2013\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2022/g, '-')
    // Remove surrogate pairs (emoji) and unsupported control chars
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[\u2600-\u27BF]/g, '')
    .replace(/[\uFE00-\uFE0F]/g, '')
    .replace(/\r/g, '');
  return s.replace(/[ \t]+/g, ' ').trim();
}

export function buildSafeFilename(rawName, fallbackPrefix, ext) {
  const clean = sanitizeTextForDocument(rawName || '')
    .replace(/\.(pdf|xlsx|xls|csv)$/i, '')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 64);
  const base = clean || `${fallbackPrefix}_${getWibDateStamp()}`;
  return `${base}.${ext}`;
}

function normalizeSection(sec) {
  if (!sec || typeof sec !== 'object') return null;
  const heading = sanitizeTextForDocument(sec.heading || sec.title || '');
  const paragraphs = Array.isArray(sec.paragraphs)
    ? sec.paragraphs.map((p) => sanitizeTextForDocument(p)).filter(Boolean)
    : sec.body
      ? [sanitizeTextForDocument(sec.body)].filter(Boolean)
      : [];
  const bullets = Array.isArray(sec.bullets)
    ? sec.bullets.map((b) => sanitizeTextForDocument(b)).filter(Boolean)
    : [];

  let table = null;
  if (sec.table && Array.isArray(sec.table.headers) && sec.table.headers.length > 0) {
    const headers = sec.table.headers.map((h) => sanitizeTextForDocument(h));
    const rows = Array.isArray(sec.table.rows)
      ? sec.table.rows
          .filter((r) => Array.isArray(r) && r.length > 0)
          .map((r) => headers.map((_, idx) => sanitizeTextForDocument(r[idx] ?? '')))
      : [];
    if (rows.length > 0 || headers.length > 0) {
      table = { headers, rows };
    }
  }

  if (!heading && paragraphs.length === 0 && bullets.length === 0 && !table) return null;
  return { heading, paragraphs, bullets, table };
}

export function normalizeDocSpec(rawSpec, fallbackTitle = 'Laporan Operasional Starlite') {
  const spec = rawSpec && typeof rawSpec === 'object' ? rawSpec : {};
  const title = sanitizeTextForDocument(spec.title || fallbackTitle) || fallbackTitle;
  const subtitle = sanitizeTextForDocument(spec.subtitle || 'Starlite by Desnarum - PT Desnarum Jaya Akasha');
  const period = sanitizeTextForDocument(spec.period || '');
  const summary = sanitizeTextForDocument(spec.summary || '');
  const highlights = Array.isArray(spec.highlights)
    ? spec.highlights
        .filter((h) => h && (h.label || h.value))
        .map((h) => ({
          label: sanitizeTextForDocument(h.label || ''),
          value: sanitizeTextForDocument(h.value ?? ''),
        }))
        .slice(0, 6)
    : [];
  const sections = Array.isArray(spec.sections)
    ? spec.sections.map(normalizeSection).filter(Boolean)
    : [];
  const format = ['pdf', 'xlsx', 'both'].includes(String(spec.format || '').toLowerCase())
    ? String(spec.format).toLowerCase()
    : 'pdf';
  const filename = sanitizeTextForDocument(spec.filename || title);
  const generatedAt = sanitizeTextForDocument(spec.generated_at || getWibTimestampLabel());

  return {
    format,
    filename,
    title,
    subtitle,
    period,
    summary,
    highlights,
    sections,
    generatedAt,
  };
}

function isNumericDisplayCell(val) {
  const s = String(val || '').trim();
  if (!s || s === '-') return false;
  return /^[+-]?\d[\d.,]*(\s*(%|HC|HP|PO|Tim|WO|Jam|m|km|\/hari|port))?$/i.test(s);
}

export function downloadAiPdfReport(rawSpec) {
  const docSpec = normalizeDocSpec(rawSpec);
  const maxCols = docSpec.sections.reduce((acc, sec) => {
    const c = sec.table?.headers?.length || 0;
    return Math.max(acc, c);
  }, 0);

  const isLandscape = maxCols >= 7;
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const footerReserve = 16;

  const NAVY = [27, 58, 138]; // #1B3A8A
  const NAVY_DARK = [15, 23, 42]; // #0F172A
  const SLATE = [71, 85, 105]; // #475569
  const MUTED = [100, 116, 139]; // #64748B
  const BORDER = [226, 232, 240]; // #E2E8F0
  const SOFT_BG = [248, 250, 252]; // #F8FAFC
  const INDIGO_BG = [238, 242, 255]; // #EEF2FF

  // Header Banner
  const titleLines = doc.setFont('helvetica', 'bold').setFontSize(14).splitTextToSize(docSpec.title, contentWidth - 10);
  const headerHeight = Math.max(28, 18 + titleLines.length * 6);

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(199, 210, 254);
  doc.text('STARLITE BY DESNARUM  |  OPSTRACKER AI REPORT', marginX, 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(224, 231, 255);
  doc.text(docSpec.generatedAt, pageWidth - marginX, 8.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(titleLines, marginX, 16.5);

  let y = headerHeight + 5;

  // Subtitle & Period Meta Strip
  const metaParts = [];
  if (docSpec.subtitle) metaParts.push(docSpec.subtitle);
  if (docSpec.period) metaParts.push(`Periode: ${docSpec.period}`);

  if (metaParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE);
    const metaLines = doc.splitTextToSize(metaParts.join('  |  '), contentWidth);
    doc.text(metaLines, marginX, y);
    y += metaLines.length * 4.2 + 2;

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 5;
  }

  const ensureSpace = (neededMm) => {
    if (y + neededMm > pageHeight - footerReserve) {
      doc.addPage();
      y = 16;
    }
  };

  // Optional KPI Highlights Strip
  if (docSpec.highlights.length > 0) {
    const count = docSpec.highlights.length;
    const gap = 3;
    const cardW = (contentWidth - gap * (count - 1)) / count;
    const cardH = 15;
    ensureSpace(cardH + 4);

    docSpec.highlights.forEach((item, idx) => {
      const x = marginX + idx * (cardW + gap);
      doc.setFillColor(...SOFT_BG);
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, cardW, cardH, 1.8, 1.8, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      const lbl = doc.splitTextToSize(item.label.toUpperCase(), cardW - 5)[0] || '';
      doc.text(lbl, x + 2.8, y + 5.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...NAVY_DARK);
      const val = doc.splitTextToSize(item.value, cardW - 5)[0] || '-';
      doc.text(val, x + 2.8, y + 11.5);
    });
    y += cardH + 5;
  }

  // Executive Summary Box
  if (docSpec.summary) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const sumLines = doc.splitTextToSize(docSpec.summary, contentWidth - 10);
    const boxH = Math.max(14, 9 + sumLines.length * 4.3);
    ensureSpace(boxH + 4);

    doc.setFillColor(...INDIGO_BG);
    doc.roundedRect(marginX, y, contentWidth, boxH, 1.5, 1.5, 'F');
    doc.setFillColor(...NAVY);
    doc.rect(marginX, y, 1.4, boxH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...NAVY);
    doc.text('RINGKASAN EKSEKUTIF', marginX + 4.5, y + 5.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...NAVY_DARK);
    doc.text(sumLines, marginX + 4.5, y + 10.2);

    y += boxH + 6;
  }

  // Sections
  for (const sec of docSpec.sections) {
    if (sec.heading) {
      ensureSpace(16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...NAVY);
      const headingLines = doc.splitTextToSize(sec.heading, contentWidth);
      doc.text(headingLines, marginX, y);
      y += headingLines.length * 4.8;

      doc.setDrawColor(199, 210, 254);
      doc.setLineWidth(0.35);
      doc.line(marginX, y + 0.5, pageWidth - marginX, y + 0.5);
      y += 4.5;
    }

    for (const para of sec.paragraphs) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...NAVY_DARK);
      const lines = doc.splitTextToSize(para, contentWidth);
      const blockH = lines.length * 4.3 + 2.2;
      ensureSpace(Math.min(blockH, 24));
      for (const line of lines) {
        ensureSpace(5);
        doc.text(line, marginX, y);
        y += 4.3;
      }
      y += 2;
    }

    if (sec.bullets.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...NAVY_DARK);
      for (const bullet of sec.bullets) {
        const lines = doc.splitTextToSize(bullet, contentWidth - 6);
        ensureSpace(Math.min(lines.length * 4.3 + 1.5, 22));
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...NAVY);
        doc.text('-', marginX + 1.5, y);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...NAVY_DARK);
        lines.forEach((line, idx) => {
          if (idx > 0) ensureSpace(5);
          doc.text(line, marginX + 5.5, y);
          y += 4.3;
        });
        y += 1.2;
      }
      y += 2;
    }

    if (sec.table && sec.table.headers.length > 0) {
      ensureSpace(22);
      const colCount = sec.table.headers.length;
      const columnStyles = {};
      for (let c = 1; c < colCount; c++) {
        const sampleVals = sec.table.rows.slice(0, 12).map((r) => r[c] || '').filter(Boolean);
        const numericCount = sampleVals.filter(isNumericDisplayCell).length;
        if (sampleVals.length > 0 && numericCount / sampleVals.length >= 0.7) {
          columnStyles[c] = { halign: 'right' };
        }
      }

      const bodyFontSize = colCount >= 8 ? 7.5 : colCount >= 6 ? 8 : 8.5;

      autoTable(doc, {
        startY: y,
        head: [sec.table.headers],
        body: sec.table.rows,
        margin: { left: marginX, right: marginX, bottom: footerReserve },
        showHead: 'everyPage',
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: bodyFontSize,
          cellPadding: { top: 2.3, right: 2.5, bottom: 2.3, left: 2.5 },
          textColor: NAVY_DARK,
          lineColor: BORDER,
          lineWidth: 0.2,
          valign: 'middle',
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: NAVY,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: bodyFontSize,
          halign: 'left',
        },
        alternateRowStyles: {
          fillColor: SOFT_BG,
        },
        columnStyles,
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === sec.table.rows.length - 1) {
            const firstCell = String(data.row.raw?.[0] || '').toUpperCase();
            if (firstCell.startsWith('TOTAL') || firstCell.startsWith('SUBTOTAL') || firstCell.startsWith('GLOBAL')) {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.fillColor = INDIGO_BG;
              data.cell.styles.textColor = NAVY;
            }
          }
        },
      });

      y = (doc.lastAutoTable?.finalY || y) + 6;
    }
  }

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 9;
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text('Dokumen Internal Operasional - Starlite by Desnarum (OpsTracker)', marginX, footerY);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, footerY, { align: 'right' });
  }

  const outFile = buildSafeFilename(docSpec.filename, 'Laporan_OpsTracker', 'pdf');
  doc.save(outFile);
  return outFile;
}

function parseExcelCellValue(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { v: '', t: 's' };
  // Indonesian thousands-formatted integer e.g. "41.264" or "-1.250"
  if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    const n = Number(s.replace(/\./g, ''));
    if (Number.isFinite(n)) return { v: n, t: 'n', numFmt: '#,##0' };
  }
  // Plain integer
  if (/^-?\d+$/.test(s) && s.length <= 12) {
    const n = Number(s);
    if (Number.isFinite(n)) return { v: n, t: 'n', numFmt: '#,##0' };
  }
  return { v: s, t: 's' };
}

function sanitizeSheetName(raw, usedNames) {
  let name = sanitizeTextForDocument(raw || 'Laporan')
    .replace(/[\[\]\:\*\?\/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);
  if (!name) name = 'Laporan';
  let candidate = name;
  let n = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${name.slice(0, 25)} ${n}`;
    n += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

const XL_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

function styleTableSheet(ws, title, subtitle, headers, rows, startRowIdx = 0) {
  const colCount = Math.max(headers.length, 2);
  const merges = ws['!merges'] || [];

  // Title banner
  XLSX.utils.sheet_add_aoa(ws, [[title]], { origin: { r: startRowIdx, c: 0 } });
  const titleRef = XLSX.utils.encode_cell({ r: startRowIdx, c: 0 });
  if (ws[titleRef]) {
    ws[titleRef].s = {
      font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '1B3A8A' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }
  for (let c = 1; c < colCount; c++) {
    const ref = XLSX.utils.encode_cell({ r: startRowIdx, c });
    ws[ref] = { v: '', t: 's', s: { fill: { fgColor: { rgb: '1B3A8A' } } } };
  }
  merges.push({ s: { r: startRowIdx, c: 0 }, e: { r: startRowIdx, c: colCount - 1 } });

  // Subtitle row
  XLSX.utils.sheet_add_aoa(ws, [[subtitle]], { origin: { r: startRowIdx + 1, c: 0 } });
  const subRef = XLSX.utils.encode_cell({ r: startRowIdx + 1, c: 0 });
  if (ws[subRef]) {
    ws[subRef].s = {
      font: { name: 'Calibri', sz: 9.5, italic: true, color: { rgb: '475569' } },
      fill: { fgColor: { rgb: 'EEF2FF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }
  for (let c = 1; c < colCount; c++) {
    const ref = XLSX.utils.encode_cell({ r: startRowIdx + 1, c });
    ws[ref] = { v: '', t: 's', s: { fill: { fgColor: { rgb: 'EEF2FF' } } } };
  }
  merges.push({ s: { r: startRowIdx + 1, c: 0 }, e: { r: startRowIdx + 1, c: colCount - 1 } });

  const headerRow = startRowIdx + 3;
  headers.forEach((h, c) => {
    const ref = XLSX.utils.encode_cell({ r: headerRow, c });
    ws[ref] = {
      v: h,
      t: 's',
      s: {
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '1E3A8A' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: XL_BORDER,
      },
    };
  });

  const colWidths = headers.map((h) => Math.max(12, Math.min(40, String(h || '').length + 4)));

  rows.forEach((row, rIdx) => {
    const r = headerRow + 1 + rIdx;
    const firstUpper = String(row[0] || '').toUpperCase();
    const isTotalRow =
      rIdx === rows.length - 1 &&
      (firstUpper.startsWith('TOTAL') || firstUpper.startsWith('SUBTOTAL') || firstUpper.startsWith('GLOBAL'));
    const zebraFill = isTotalRow ? 'EEF2FF' : rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';

    headers.forEach((_, c) => {
      const rawVal = row[c] ?? '';
      const parsed = parseExcelCellValue(rawVal);
      const isRight = parsed.t === 'n' || (c > 0 && isNumericDisplayCell(rawVal));
      const ref = XLSX.utils.encode_cell({ r, c });
      ws[ref] = {
        v: parsed.v,
        t: parsed.t,
        ...(parsed.numFmt ? { z: parsed.numFmt } : {}),
        s: {
          font: {
            name: 'Calibri',
            sz: 10,
            bold: isTotalRow,
            color: { rgb: isTotalRow ? '1B3A8A' : '0F172A' },
          },
          fill: { fgColor: { rgb: zebraFill } },
          alignment: {
            horizontal: isRight ? 'right' : 'left',
            vertical: 'center',
            wrapText: true,
          },
          border: XL_BORDER,
        },
      };

      const displayLen = String(rawVal || '').length + 3;
      if (displayLen > colWidths[c]) {
        colWidths[c] = Math.min(48, displayLen);
      }
    });
  });

  const endRow = headerRow + rows.length;
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(endRow, headerRow), c: colCount - 1 },
  });
  ws['!merges'] = merges;
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  ws['!rows'] = [
    { hpt: 26 },
    { hpt: 19 },
    { hpt: 8 },
    { hpt: 22 },
  ];
}

export function downloadAiExcelReport(rawSpec) {
  const docSpec = normalizeDocSpec(rawSpec);
  const wb = XLSX.utils.book_new();
  const usedNames = new Set();

  const tableSections = docSpec.sections.filter((s) => s.table && s.table.headers.length > 0);
  const metaSubtitle = [
    docSpec.subtitle,
    docSpec.period ? `Periode: ${docSpec.period}` : '',
    `Dicetak: ${docSpec.generatedAt}`,
  ]
    .filter(Boolean)
    .join('  |  ');

  // If there is summary/narrative text or multiple tables, create a clean Ringkasan sheet first
  const hasNarrative =
    Boolean(docSpec.summary) ||
    docSpec.highlights.length > 0 ||
    docSpec.sections.some((s) => s.paragraphs.length > 0 || s.bullets.length > 0);

  if (tableSections.length === 0 || hasNarrative || tableSections.length > 1) {
    const summaryRows = [];
    if (docSpec.summary) {
      summaryRows.push(['Ringkasan Eksekutif', docSpec.summary]);
    }
    for (const h of docSpec.highlights) {
      summaryRows.push([h.label || 'Metrik', h.value]);
    }
    for (const sec of docSpec.sections) {
      if (sec.paragraphs.length > 0 || sec.bullets.length > 0) {
        const combined = [...sec.paragraphs, ...sec.bullets.map((b) => `- ${b}`)].join('\n');
        summaryRows.push([sec.heading || 'Catatan', combined]);
      }
    }

    if (summaryRows.length > 0 || tableSections.length === 0) {
      const wsSum = {};
      styleTableSheet(
        wsSum,
        docSpec.title,
        metaSubtitle,
        ['Bagian / Topik', 'Uraian'],
        summaryRows.length > 0 ? summaryRows : [['Info', 'Tidak ada data uraian.']]
      );
      wsSum['!cols'] = [{ wch: 28 }, { wch: 78 }];
      XLSX.utils.book_append_sheet(wb, wsSum, sanitizeSheetName('Ringkasan', usedNames));
    }
  }

  tableSections.forEach((sec, idx) => {
    const ws = {};
    const sheetTitle = sec.heading ? `${docSpec.title} - ${sec.heading}` : docSpec.title;
    styleTableSheet(ws, sheetTitle, metaSubtitle, sec.table.headers, sec.table.rows);
    const tabName = sanitizeSheetName(sec.heading || `Data ${idx + 1}`, usedNames);
    XLSX.utils.book_append_sheet(wb, ws, tabName);
  });

  const outFile = buildSafeFilename(docSpec.filename, 'Laporan_OpsTracker', 'xlsx');
  XLSX.writeFile(wb, outFile);
  return outFile;
}

export function hasMarkdownTable(markdownText) {
  const lines = String(markdownText || '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    const l1 = lines[i].trim();
    const l2 = lines[i + 1].trim();
    if (l1.includes('|') && /^\|?[\s:-]+\|[\s|:-]*$/.test(l2)) {
      return true;
    }
  }
  return false;
}

export function parseMarkdownToDocSpec(markdownText, fallbackTitle = 'Laporan OpsTracker AI') {
  const lines = String(markdownText || '').replace(/\r/g, '').split('\n');
  const sections = [];
  let title = '';
  let period = '';

  let current = { heading: '', paragraphs: [], bullets: [], table: null };

  const pushCurrent = () => {
    if (
      current.heading ||
      current.paragraphs.length > 0 ||
      current.bullets.length > 0 ||
      current.table
    ) {
      sections.push(current);
    }
    current = { heading: '', paragraphs: [], bullets: [], table: null };
  };

  const parsePipeRow = (line) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => sanitizeTextForDocument(c));

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      i += 1;
      continue;
    }

    // Detect Periode line
    const periodMatch = trimmed.match(/^(?:\*\*)?Periode(?:\s+Data)?(?:\*\*)?\s*:\s*(.+)$/i);
    if (periodMatch && !period) {
      period = sanitizeTextForDocument(periodMatch[1]);
      i += 1;
      continue;
    }

    // Markdown heading
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      const hText = sanitizeTextForDocument(headingMatch[1]);
      if (!title && sections.length === 0 && current.paragraphs.length === 0 && !current.table) {
        title = hText;
      } else {
        pushCurrent();
        current.heading = hText;
      }
      i += 1;
      continue;
    }

    // Standalone bold heading line (e.g. **1. RINGKASAN EKSEKUTIF** or **Statistik Per Sektor**)
    const boldHeadingMatch = trimmed.match(/^\*\*([^*]{3,90})\*\*$/);
    if (boldHeadingMatch && !trimmed.includes(':')) {
      const hText = sanitizeTextForDocument(boldHeadingMatch[1]);
      if (!title && sections.length === 0 && current.paragraphs.length === 0 && !current.table) {
        title = hText;
      } else {
        pushCurrent();
        current.heading = hText;
      }
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const headers = parsePipeRow(trimmed);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes('|') && !/^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i].trim())) {
        const row = parsePipeRow(lines[i]);
        if (row.some(Boolean)) rows.push(row);
        i += 1;
      }
      if (current.table) {
        pushCurrent();
      }
      current.table = { headers, rows };
      continue;
    }

    // Bullet or numbered item
    const listMatch = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (listMatch) {
      const item = sanitizeTextForDocument(listMatch[1]);
      if (item) current.bullets.push(item);
      i += 1;
      continue;
    }

    // Normal paragraph
    const para = sanitizeTextForDocument(trimmed);
    if (para) current.paragraphs.push(para);
    i += 1;
  }

  pushCurrent();

  // Pick a nice title if none found
  const resolvedTitle =
    title ||
    sections.find((s) => s.heading)?.heading ||
    fallbackTitle;

  return normalizeDocSpec({
    format: hasMarkdownTable(markdownText) ? 'both' : 'pdf',
    filename: resolvedTitle,
    title: resolvedTitle,
    period,
    sections,
  });
}

