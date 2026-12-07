import { useEffect, useId, useMemo, useState } from 'react';
import { Copy, X } from 'lucide-react';
import type { MeetingRecord } from '../types/meeting';
import { NativeDialog } from './NativeDialog';
import { InfoTip } from './InfoTip';

export interface CloneMeetingOptions {
  title: string;
  date: string;
  time: string;
  includeWalkIns: boolean;
}

interface CloneMeetingModalProps {
  open: boolean;
  sourceMeeting: MeetingRecord | null;
  onCancel: () => void;
  onConfirm: (options: CloneMeetingOptions) => void;
}

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function CloneMeetingModal({
  open,
  sourceMeeting,
  onCancel,
  onConfirm,
}: CloneMeetingModalProps) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(getTodayIso);
  const [time, setTime] = useState('');
  const [includeWalkIns, setIncludeWalkIns] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open || !sourceMeeting) return;
    const baseTitle = sourceMeeting.info.title.trim() || '未命名會議';
    setTitle(baseTitle.endsWith('（複製）') ? baseTitle : `${baseTitle}（複製）`);
    setDate(getTodayIso());
    setTime(sourceMeeting.info.time || '14:00 - 16:00');
    setIncludeWalkIns(false);
  }, [open, sourceMeeting]);

  const rosterCounts = useMemo(() => {
    if (!sourceMeeting) return { formal: 0, walkIn: 0 };
    let walkIn = 0;
    for (const a of sourceMeeting.attendees) {
      if (a.isWalkIn) walkIn += 1;
    }
    return {
      formal: sourceMeeting.attendees.length - walkIn,
      walkIn,
    };
  }, [sourceMeeting]);

  if (!open || !sourceMeeting) return null;

  const targetCount = rosterCounts.formal + (includeWalkIns ? rosterCounts.walkIn : 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    onConfirm({
      title: trimmedTitle,
      date: date.trim() || getTodayIso(),
      time: time.trim(),
      includeWalkIns,
    });
  };

  return (
    <NativeDialog
      open={open}
      onClose={onCancel}
      ariaLabelledBy={titleId}
      className="w-full max-w-md"
    >
      <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f]/10 text-[#1e3a5f]">
              <Copy className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 id={titleId} className="text-base font-bold text-slate-900">
                  複製為新例行會議
                </h1>
                <InfoTip
                  text={`將沿用地點、主持人、主辦單位、備註、餐飲、浮水印與 ${targetCount} 位名單，並自動清空舊簽名與報到狀態。`}
                />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                來源：{sourceMeeting.info.title || '未命名會議'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="關閉"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="clone-title" className="block text-xs font-medium text-slate-700">
              新會議名稱 *
            </label>
            <input
              id="clone-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="clone-date" className="block text-xs font-medium text-slate-700">
                新會議日期
              </label>
              <input
                id="clone-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="clone-time" className="block text-xs font-medium text-slate-700">
                會議時間
              </label>
              <input
                id="clone-time"
                type="text"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="14:00 - 16:00"
                className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>
          </div>

          {rosterCounts.walkIn > 0 && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={includeWalkIns}
                onChange={(e) => setIncludeWalkIns(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              一併帶入上次現場補登人員（{rosterCounts.walkIn} 人）
            </label>
          )}

          <p className="text-xs text-slate-500">
            將帶入 <strong className="font-mono text-[#1e3a5f]">{targetCount}</strong> 位名單並自動清空舊簽名。
          </p>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46]"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              建立複製會議
            </button>
          </div>
        </form>
      </div>
    </NativeDialog>
  );
}
