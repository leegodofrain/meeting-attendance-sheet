import { jsPDF } from 'jspdf';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type MeetingInfo,
} from '../types/meeting';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 14;
const CONTENT_WIDTH_MM = A4_WIDTH_MM - MARGIN_MM * 2; // 182mm
const PX_PER_MM = 9.5; // ~241 DPI crisp text & signatures

const FONT_FAMILY =
  '"Noto Sans TC", "Plus Jakarta Sans", "PingFang TC", "Microsoft JhengHei", sans-serif';
const MONO_FAMILY = '"JetBrains Mono", ui-monospace, monospace';

function mm(val: number): number {
  return Math.round(val * PX_PER_MM);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  if (!text) return [''];
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = '';

  for (const ch of chars) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && chars.join('') !== lines.join('')) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : last;
  }
  return lines;
}

function formatTimeShort(ts?: string): string {
  if (!ts) return '未報到';
  // Extract HH:mm:ss if format is YYYY-MM-DD HH:mm:ss
  const parts = ts.split(' ');
  return parts.length > 1 ? parts[1] : ts;
}

function createPageCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = mm(A4_WIDTH_MM);
  canvas.height = mm(A4_HEIGHT_MM);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  pageNumber: number,
  totalPages: number,
  exportedAt: string
) {
  const footerY = A4_HEIGHT_MM - 10;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = mm(0.25);
  ctx.beginPath();
  ctx.moveTo(mm(MARGIN_MM), mm(footerY - 3.5));
  ctx.lineTo(mm(A4_WIDTH_MM - MARGIN_MM), mm(footerY - 3.5));
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = `400 ${mm(2.7)}px ${FONT_FAMILY}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`產製時間：${exportedAt}`, mm(MARGIN_MM), mm(footerY));

  ctx.textAlign = 'right';
  ctx.fillText(`第 ${pageNumber} 頁 / 共 ${totalPages} 頁`, mm(A4_WIDTH_MM - MARGIN_MM), mm(footerY));
}

interface ColumnDef {
  label: string;
  widthMm: number;
  align: CanvasTextAlign;
}

const COLUMNS: ColumnDef[] = [
  { label: '序號', widthMm: 14, align: 'center' },
  { label: '單位', widthMm: 46, align: 'left' },
  { label: '姓名 / 職稱', widthMm: 34, align: 'left' },
  { label: '報到時間', widthMm: 26, align: 'center' },
  { label: '手寫簽名', widthMm: 62, align: 'center' },
];

function drawTableHeader(ctx: CanvasRenderingContext2D, yMm: number): number {
  const headerH = 9.5;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(mm(MARGIN_MM), mm(yMm), mm(CONTENT_WIDTH_MM), mm(headerH));

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = mm(0.3);
  ctx.strokeRect(mm(MARGIN_MM), mm(yMm), mm(CONTENT_WIDTH_MM), mm(headerH));

  ctx.fillStyle = '#0f172a';
  ctx.font = `600 ${mm(3.1)}px ${FONT_FAMILY}`;
  ctx.textBaseline = 'middle';

  let cursorX = MARGIN_MM;
  for (let i = 0; i < COLUMNS.length; i++) {
    const col = COLUMNS[i];
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(mm(cursorX), mm(yMm));
      ctx.lineTo(mm(cursorX), mm(yMm + headerH));
      ctx.stroke();
    }

    ctx.textAlign = col.align;
    const textX =
      col.align === 'center'
        ? cursorX + col.widthMm / 2
        : col.align === 'right'
        ? cursorX + col.widthMm - 3
        : cursorX + 3;
    ctx.fillText(col.label, mm(textX), mm(yMm + headerH / 2));
    cursorX += col.widthMm;
  }

  return yMm + headerH;
}

function drawFirstPageHeader(
  ctx: CanvasRenderingContext2D,
  meeting: MeetingInfo,
  stats: AttendanceStats
): number {
  let y = MARGIN_MM;

  // Top executive navy rule
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(1.4));
  y += 5;

  // Small document classification kicker
  ctx.fillStyle = '#475569';
  ctx.font = `500 ${mm(3.0)}px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('會議簽到冊', mm(MARGIN_MM), mm(y));
  y += 5.2;

  // Meeting Title
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${mm(5.6)}px ${FONT_FAMILY}`;
  const titleLines = wrapText(ctx, meeting.title || '未命名會議', mm(CONTENT_WIDTH_MM), 2);
  for (const line of titleLines) {
    ctx.fillText(line, mm(MARGIN_MM), mm(y));
    y += 7.5;
  }
  y += 2;

  // Structured Meeting Info Grid (2 columns x 3 rows)
  const infoItems: Array<[string, string]> = [
    ['會議日期', meeting.date || '—'],
    ['會議時間', meeting.time || '—'],
    ['會議地點', meeting.location || '—'],
    ['主持人', meeting.host || '—'],
    ['主辦單位', meeting.organizer || '—'],
    ['會議備註', meeting.notes || '—'],
  ];

  const rowH = 8.2;
  const halfW = CONTENT_WIDTH_MM / 2;
  const labelW = 22;

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = mm(0.28);

  const infoStartY = y;
  for (let rowIdx = 0; rowIdx < 3; rowIdx++) {
    const ry = infoStartY + rowIdx * rowH;
    for (let colIdx = 0; colIdx < 2; colIdx++) {
      const [label, val] = infoItems[rowIdx * 2 + colIdx];
      const rx = MARGIN_MM + colIdx * halfW;

      // Label cell background
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(mm(rx), mm(ry), mm(labelW), mm(rowH));

      // Borders
      ctx.strokeRect(mm(rx), mm(ry), mm(labelW), mm(rowH));
      ctx.strokeRect(mm(rx + labelW), mm(ry), mm(halfW - labelW), mm(rowH));

      // Label text
      ctx.fillStyle = '#475569';
      ctx.font = `600 ${mm(2.85)}px ${FONT_FAMILY}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(label, mm(rx + 2.5), mm(ry + rowH / 2));

      // Value text
      ctx.fillStyle = '#0f172a';
      ctx.font = `400 ${mm(2.9)}px ${FONT_FAMILY}`;
      const valLines = wrapText(ctx, val, mm(halfW - labelW - 5), 1);
      ctx.fillText(valLines[0] ?? '', mm(rx + labelW + 2.5), mm(ry + rowH / 2));
    }
  }

  y = infoStartY + rowH * 3 + 4.5;

  // Attendance Summary Strip (應到 / 實到 / 請假 / 未到 / 出席率)
  const statH = 14.5;
  const statCols = [
    { label: '應到人數', value: `${stats.expected} 人`, accent: '#0f172a' },
    {
      label: stats.proxyCount > 0 ? `實到人數（含代理${stats.proxyCount}）` : '實到人數',
      value: `${stats.attended} 人`,
      accent: '#15803d',
    },
    { label: '請假人數', value: `${stats.leave} 人`, accent: '#1d4ed8' },
    { label: '未到人數', value: `${stats.absent} 人`, accent: '#b45309' },
    { label: '出席率', value: `${stats.rate.toFixed(1)}%`, accent: '#1e3a5f' },
  ];
  const statColW = CONTENT_WIDTH_MM / statCols.length;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(statH));
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = mm(0.3);
  ctx.strokeRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(statH));

  statCols.forEach((item, idx) => {
    const sx = MARGIN_MM + idx * statColW;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(mm(sx), mm(y));
      ctx.lineTo(mm(sx), mm(y + statH));
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${mm(2.7)}px ${FONT_FAMILY}`;
    ctx.fillText(item.label, mm(sx + statColW / 2), mm(y + 4.6));

    ctx.fillStyle = item.accent;
    ctx.font = `700 ${mm(4.3)}px ${MONO_FAMILY}, ${FONT_FAMILY}`;
    ctx.fillText(item.value, mm(sx + statColW / 2), mm(y + 10.4));
  });

  y += statH + 5;

  // Section heading for Roster
  ctx.fillStyle = '#0f172a';
  ctx.font = `600 ${mm(3.4)}px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('與會人員名冊及簽名欄', mm(MARGIN_MM), mm(y));
  y += 5.5;

  return y;
}

function drawContinuationHeader(ctx: CanvasRenderingContext2D, meeting: MeetingInfo): number {
  let y = MARGIN_MM;
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(0.9));
  y += 4;

  ctx.fillStyle = '#0f172a';
  ctx.font = `600 ${mm(3.6)}px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const titleLine = wrapText(ctx, `${meeting.title} — 簽到名冊（續）`, mm(CONTENT_WIDTH_MM - 32), 1)[0];
  ctx.fillText(titleLine, mm(MARGIN_MM), mm(y));

  ctx.fillStyle = '#64748b';
  ctx.font = `400 ${mm(2.8)}px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillText(meeting.date || '', mm(A4_WIDTH_MM - MARGIN_MM), mm(y + 0.6));

  y += 7;
  return y;
}

export interface PdfExportOptions {
  onlyCheckedIn?: boolean;
}

export async function generateAttendancePDF(
  meeting: MeetingInfo,
  allAttendees: Attendee[],
  stats: AttendanceStats,
  options: PdfExportOptions = {}
): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const targetAttendees = options.onlyCheckedIn
    ? allAttendees.filter((a) => getAttendeeStatus(a) === 'checked_in')
    : allAttendees;

  // Preload all handwritten signature images in parallel
  const signatureMap = new Map<string, HTMLImageElement>();
  await Promise.all(
    targetAttendees.map(async (att) => {
      if (getAttendeeStatus(att) === 'checked_in' && att.signatureDataUrl) {
        const img = await loadImage(att.signatureDataUrl);
        if (img) signatureMap.set(att.id, img);
      }
    })
  );

  const pages: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];
  const ROW_HEIGHT_MM = 16.5;
  const MAX_CONTENT_BOTTOM_MM = A4_HEIGHT_MM - 17;

  // Start Page 1
  let currentPage = createPageCanvas();
  pages.push(currentPage);
  let y = drawFirstPageHeader(currentPage.ctx, meeting, stats);
  y = drawTableHeader(currentPage.ctx, y);

  if (targetAttendees.length === 0) {
    const ctx = currentPage.ctx;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = mm(0.28);
    ctx.strokeRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(18));
    ctx.fillStyle = '#64748b';
    ctx.font = `400 ${mm(3.1)}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('目前尚無符合條件之與會人員資料', mm(MARGIN_MM + CONTENT_WIDTH_MM / 2), mm(y + 9));
  } else {
    targetAttendees.forEach((attendee, idx) => {
      if (y + ROW_HEIGHT_MM > MAX_CONTENT_BOTTOM_MM) {
        currentPage = createPageCanvas();
        pages.push(currentPage);
        y = drawContinuationHeader(currentPage.ctx, meeting);
        y = drawTableHeader(currentPage.ctx, y);
      }

      const ctx = currentPage.ctx;
      const isAlt = idx % 2 === 1;
      if (isAlt) {
        ctx.fillStyle = '#fcfdfe';
        ctx.fillRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(ROW_HEIGHT_MM));
      }

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = mm(0.26);
      ctx.strokeRect(mm(MARGIN_MM), mm(y), mm(CONTENT_WIDTH_MM), mm(ROW_HEIGHT_MM));

      // Draw column dividers
      let cursorX = MARGIN_MM;
      for (let c = 0; c < COLUMNS.length; c++) {
        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(mm(cursorX), mm(y));
          ctx.lineTo(mm(cursorX), mm(y + ROW_HEIGHT_MM));
          ctx.stroke();
        }
        cursorX += COLUMNS[c].widthMm;
      }

      const centerY = y + ROW_HEIGHT_MM / 2;

      // Col 0: Sequence No.
      let colX = MARGIN_MM;
      ctx.fillStyle = '#475569';
      ctx.font = `500 ${mm(3.0)}px ${MONO_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1).padStart(2, '0'), mm(colX + COLUMNS[0].widthMm / 2), mm(centerY));
      colX += COLUMNS[0].widthMm;

      // Col 1: Unit
      ctx.fillStyle = '#1e293b';
      ctx.font = `400 ${mm(3.0)}px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      const unitLines = wrapText(ctx, attendee.unit || '未填寫單位', mm(COLUMNS[1].widthMm - 6), 2);
      if (unitLines.length === 1) {
        ctx.fillText(unitLines[0], mm(colX + 3), mm(centerY));
      } else {
        ctx.fillText(unitLines[0], mm(colX + 3), mm(centerY - 2.3));
        ctx.fillText(unitLines[1], mm(colX + 3), mm(centerY + 2.3));
      }
      colX += COLUMNS[1].widthMm;

      // Col 2: Name (+ EmployeeId / Title / Proxy)
      const attStatus = getAttendeeStatus(attendee);
      const hasProxy = attStatus === 'checked_in' && Boolean(attendee.proxyName?.trim());
      const nameDisplay = attendee.employeeId
        ? `${attendee.name} (${attendee.employeeId})`
        : attendee.name;
      ctx.textAlign = 'left';
      if (hasProxy) {
        ctx.fillStyle = '#0f172a';
        ctx.font = `600 ${mm(3.15)}px ${FONT_FAMILY}`;
        ctx.fillText(
          wrapText(ctx, nameDisplay, mm(COLUMNS[2].widthMm - 6), 1)[0],
          mm(colX + 3),
          mm(centerY - 2.3)
        );
        ctx.fillStyle = '#4338ca';
        ctx.font = `500 ${mm(2.45)}px ${FONT_FAMILY}`;
        const proxyLabel = attendee.proxyTitle
          ? `代：${attendee.proxyName}（${attendee.proxyTitle}）`
          : `代：${attendee.proxyName}`;
        ctx.fillText(
          wrapText(ctx, proxyLabel, mm(COLUMNS[2].widthMm - 6), 1)[0],
          mm(colX + 3),
          mm(centerY + 2.4)
        );
      } else if (attendee.title) {
        ctx.fillStyle = '#0f172a';
        ctx.font = `600 ${mm(3.2)}px ${FONT_FAMILY}`;
        ctx.fillText(wrapText(ctx, nameDisplay, mm(COLUMNS[2].widthMm - 6), 1)[0], mm(colX + 3), mm(centerY - 2.2));
        ctx.fillStyle = '#64748b';
        ctx.font = `400 ${mm(2.5)}px ${FONT_FAMILY}`;
        ctx.fillText(wrapText(ctx, attendee.title, mm(COLUMNS[2].widthMm - 6), 1)[0], mm(colX + 3), mm(centerY + 2.4));
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.font = `600 ${mm(3.3)}px ${FONT_FAMILY}`;
        ctx.fillText(wrapText(ctx, nameDisplay, mm(COLUMNS[2].widthMm - 6), 1)[0], mm(colX + 3), mm(centerY));
      }
      colX += COLUMNS[2].widthMm;

      // Col 3: Check-in Status / Time
      ctx.textAlign = 'center';
      if (attStatus === 'checked_in') {
        ctx.fillStyle = hasProxy ? '#4338ca' : '#15803d';
        ctx.font = `600 ${mm(2.7)}px ${FONT_FAMILY}`;
        ctx.fillText(hasProxy ? '代理報到' : '已報到', mm(colX + COLUMNS[3].widthMm / 2), mm(centerY - 2.1));
        ctx.fillStyle = '#475569';
        ctx.font = `400 ${mm(2.5)}px ${MONO_FAMILY}`;
        ctx.fillText(formatTimeShort(attendee.checkedInAt), mm(colX + COLUMNS[3].widthMm / 2), mm(centerY + 2.3));
      } else if (attStatus === 'leave') {
        ctx.fillStyle = '#1d4ed8';
        ctx.font = `600 ${mm(2.8)}px ${FONT_FAMILY}`;
        ctx.fillText('請假', mm(colX + COLUMNS[3].widthMm / 2), mm(attendee.checkedInAt ? centerY - 2.1 : centerY));
        if (attendee.checkedInAt) {
          ctx.fillStyle = '#64748b';
          ctx.font = `400 ${mm(2.4)}px ${MONO_FAMILY}`;
          ctx.fillText(formatTimeShort(attendee.checkedInAt), mm(colX + COLUMNS[3].widthMm / 2), mm(centerY + 2.3));
        }
      } else if (attStatus === 'absent') {
        ctx.fillStyle = '#b91c1c';
        ctx.font = `600 ${mm(2.8)}px ${FONT_FAMILY}`;
        ctx.fillText('未到', mm(colX + COLUMNS[3].widthMm / 2), mm(attendee.checkedInAt ? centerY - 2.1 : centerY));
        if (attendee.checkedInAt) {
          ctx.fillStyle = '#64748b';
          ctx.font = `400 ${mm(2.4)}px ${MONO_FAMILY}`;
          ctx.fillText(formatTimeShort(attendee.checkedInAt), mm(colX + COLUMNS[3].widthMm / 2), mm(centerY + 2.3));
        }
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `400 ${mm(2.8)}px ${FONT_FAMILY}`;
        ctx.fillText('未報到', mm(colX + COLUMNS[3].widthMm / 2), mm(centerY));
      }
      colX += COLUMNS[3].widthMm;

      // Col 4: Handwritten Signature / Leave / Absent Notice
      const sigImg = signatureMap.get(attendee.id);
      if (attStatus === 'checked_in' && sigImg) {
        const padX = 3;
        const padY = 1.6;
        const maxW = mm(COLUMNS[4].widthMm - padX * 2);
        const maxH = mm(ROW_HEIGHT_MM - padY * 2);
        const scale = Math.min(maxW / sigImg.width, maxH / sigImg.height);
        const drawW = sigImg.width * scale;
        const drawH = sigImg.height * scale;
        const drawX = mm(colX) + (mm(COLUMNS[4].widthMm) - drawW) / 2;
        const drawY = mm(y) + (mm(ROW_HEIGHT_MM) - drawH) / 2;
        ctx.drawImage(sigImg, drawX, drawY, drawW, drawH);
      } else if (attStatus === 'leave') {
        ctx.fillStyle = '#1d4ed8';
        ctx.font = `500 ${mm(2.85)}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        const noteText = attendee.statusNote ? `請假（${attendee.statusNote}）` : '請假';
        ctx.fillText(
          wrapText(ctx, noteText, mm(COLUMNS[4].widthMm - 6), 1)[0],
          mm(colX + COLUMNS[4].widthMm / 2),
          mm(centerY)
        );
      } else if (attStatus === 'absent') {
        ctx.fillStyle = '#b91c1c';
        ctx.font = `500 ${mm(2.85)}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        const noteText = attendee.statusNote ? `未到（${attendee.statusNote}）` : '未到';
        ctx.fillText(
          wrapText(ctx, noteText, mm(COLUMNS[4].widthMm - 6), 1)[0],
          mm(colX + COLUMNS[4].widthMm / 2),
          mm(centerY)
        );
      } else {
        // Subtle blank signature line for paper backup
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = mm(0.25);
        ctx.beginPath();
        ctx.moveTo(mm(colX + 10), mm(y + ROW_HEIGHT_MM - 4.2));
        ctx.lineTo(mm(colX + COLUMNS[4].widthMm - 10), mm(y + ROW_HEIGHT_MM - 4.2));
        ctx.stroke();
      }

      y += ROW_HEIGHT_MM;
    });
  }

  // Draw footers with accurate total page count
  const exportedAt = new Date().toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((page, index) => {
    drawFooter(page.ctx, index + 1, pages.length, exportedAt);
    if (index > 0) {
      pdf.addPage();
    }
    const imgData = page.canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  });

  const safeTitle = (meeting.title.trim() || '會議簽到').replace(/[\\/:*?"<>|]/g, '_');
  const datePart = meeting.date ? `_${meeting.date}` : '';
  pdf.save(`${safeTitle}${datePart}_簽到冊.pdf`);
}
