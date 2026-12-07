import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  Link2,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import type { CloudSyncConfig, MeetingRecord } from '../types/meeting';
import {
  buildQuickConnectUrl,
  DEFAULT_READ_FLOW_URL,
  DEFAULT_WRITE_FLOW_URL,
  fetchCloudState,
  getEffectiveReadUrl,
  getEffectiveWriteUrl,
  hasCustomFlowUrls,
  hasDefaultFlowUrls,
  hasEffectiveFlowUrls,
  normalizeCloudConfigForSave,
  validateFlowUrl,
} from '../utils/cloudSync';

interface CloudSyncViewProps {
  config: CloudSyncConfig;
  lastSyncedAt: string | null;
  openAdvancedByDefault?: boolean;
  onSaveAndConnect: (nextConfig: CloudSyncConfig, remoteMeetings: MeetingRecord[]) => void;
  onDisconnect: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

const READ_TRIGGER_SCHEMA = `{
  "type": "object",
  "properties": {
    "passcode": { "type": "string" }
  }
}`;

const READ_RESPONSE_BODY = `{
  "ok": true,
  "meetings": @{outputs('取得項目_會議')?['body/value']},
  "attendees": @{outputs('取得項目_人員')?['body/value']},
  "documents": @{outputs('取得檔案_僅內容_會議文件')?['body/value']}
}`;

const WRITE_TRIGGER_SCHEMA = `{
  "type": "object",
  "properties": {
    "passcode": { "type": "string" },
    "action": { "type": "string" },
    "spItemId": { "type": "integer" },
    "meetingCode": { "type": "string" },
    "attendeeCode": { "type": "string" },
    "docId": { "type": "string" },
    "fileName": { "type": "string" },
    "contentBase64": { "type": "string" },
    "mode": { "type": "string" },
    "meeting": {
      "type": "object",
      "properties": {
        "MeetingCode": { "type": "string" },
        "Title": { "type": "string" },
        "MeetingDate": { "type": "string" },
        "MeetingTime": { "type": "string" },
        "Location": { "type": "string" },
        "Host": { "type": "string" },
        "Organizer": { "type": "string" },
        "Notes": { "type": "string" },
        "DocAccessEnabled": { "type": "string" },
        "DocAccessEnd": { "type": "string" },
        "DocWatermarkEnabled": { "type": "string" },
        "MeetingStatus": { "type": "string" },
        "CreatedAt": { "type": "string" },
        "UpdatedAt": { "type": "string" }
      }
    },
    "doc": {
      "type": "object",
      "properties": {
        "DocId": { "type": "string" },
        "MeetingCode": { "type": "string" },
        "Title": { "type": "string" },
        "FileName": { "type": "string" },
        "FileSize": { "type": "integer" },
        "PageCount": { "type": "integer" },
        "UploadedAt": { "type": "string" }
      }
    },
    "attendee": {
      "type": "object",
      "properties": {
        "AttendeeCode": { "type": "string" },
        "MeetingCode": { "type": "string" },
        "Title": { "type": "string" },
        "Unit": { "type": "string" },
        "JobTitle": { "type": "string" },
        "CheckStatus": { "type": "string" },
        "StatusNote": { "type": "string" },
        "CheckedInAt": { "type": "string" },
        "SignatureData": { "type": "string" },
        "IsWalkIn": { "type": "string" }
      }
    },
    "attendees": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "AttendeeCode": { "type": "string" },
          "MeetingCode": { "type": "string" },
          "Title": { "type": "string" },
          "Unit": { "type": "string" },
          "JobTitle": { "type": "string" },
          "CheckStatus": { "type": "string" },
          "StatusNote": { "type": "string" },
          "CheckedInAt": { "type": "string" },
          "SignatureData": { "type": "string" },
          "IsWalkIn": { "type": "string" }
        }
      }
    }
  }
}`;

export function CloudSyncView({
  config,
  lastSyncedAt,
  openAdvancedByDefault = false,
  onSaveAndConnect,
  onDisconnect,
  onNotify,
}: CloudSyncViewProps) {
  const [draft, setDraft] = useState<CloudSyncConfig>(config);
  const [showPasscode, setShowPasscode] = useState(false);
  const [showAdvancedUrls, setShowAdvancedUrls] = useState(
    () => openAdvancedByDefault || hasCustomFlowUrls(config)
  );
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [guideTab, setGuideTab] = useState<'sharepoint' | 'read' | 'write' | 'github'>('sharepoint');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    if (openAdvancedByDefault) {
      setShowAdvancedUrls(true);
    }
  }, [openAdvancedByDefault]);

  const defaultsConfigured = hasDefaultFlowUrls();
  const customOverridesActive = hasCustomFlowUrls(draft);

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(`已複製${label}`);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify('瀏覽器不支援自動複製，請手動選取文字複製', 'error');
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.passcode.trim()) {
      setTestResult({ ok: false, text: '請填寫「公司通行碼」。' });
      return;
    }

    if (!hasEffectiveFlowUrls(draft)) {
      setShowAdvancedUrls(true);
      setTestResult({
        ok: false,
        text: '尚未設定讀取或寫入流程網址，請於系統預設常數（.env / cloudSync.ts）或下方「進階設定」中填入。',
      });
      return;
    }

    const readCheck = validateFlowUrl(getEffectiveReadUrl(draft));
    if (!readCheck.ok) {
      setShowAdvancedUrls(true);
      setTestResult({ ok: false, text: `讀取流程網址不合法：${readCheck.reason}` });
      return;
    }
    const writeCheck = validateFlowUrl(getEffectiveWriteUrl(draft));
    if (!writeCheck.ok) {
      setShowAdvancedUrls(true);
      setTestResult({ ok: false, text: `寫入流程網址不合法：${writeCheck.reason}` });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const next = normalizeCloudConfigForSave({
        ...draft,
        enabled: true,
      });
      const remoteMeetings = await fetchCloudState(next);
      onSaveAndConnect(next, remoteMeetings);
      setTestResult({
        ok: true,
        text: `連線驗證成功！已從公司 SharePoint 讀取 ${remoteMeetings.length} 場會議，多台平板同步已啟用。`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '連線失敗，請檢查公司通行碼與流程網址設定';
      setTestResult({ ok: false, text: msg });
    } finally {
      setIsTesting(false);
    }
  };

  const handleCopyQuickLink = async () => {
    if (!draft.passcode.trim()) {
      onNotify('請先填入「公司通行碼」，才能產生平板快速連線網址', 'error');
      return;
    }
    if (!hasEffectiveFlowUrls(draft)) {
      setShowAdvancedUrls(true);
      onNotify('尚未設定預設或自訂流程網址，請先完成流程網址配置', 'error');
      return;
    }
    const url = buildQuickConnectUrl({ ...draft, enabled: true });
    await copyText('quicklink', url, '平板快速連線網址（僅限內部同事使用）');
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Connection Settings */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              公司 SharePoint 雲端同步設定（Power Automate）
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              讀取與寫入流程網址已整合為系統預設常數，一般使用只需輸入「公司通行碼」即可完成連線驗證；設定僅儲存在本機瀏覽器。
            </p>
          </div>
          <div className="text-right">
            <p
              className={`text-xs font-semibold ${
                config.enabled ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {config.enabled ? '目前模式：SharePoint 雲端同步' : '目前模式：本機單機模式'}
            </p>
            {config.enabled && lastSyncedAt && (
              <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                最後同步：{lastSyncedAt}
              </p>
            )}
          </div>
        </div>

        <form onSubmit={(e) => void handleConnectSubmit(e)} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label htmlFor="cloud-passcode" className="block text-xs font-medium text-slate-700">
                1. 公司內部通行碼（驗證用請求參數）
              </label>
              <div className="relative mt-1.5">
                <input
                  id="cloud-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={draft.passcode}
                  onChange={(e) => setDraft((d) => ({ ...d, passcode: e.target.value }))}
                  placeholder="例如：CompanyCheckIn2026!"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? '隱藏通行碼' : '顯示通行碼'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                >
                  {showPasscode ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="poll-interval" className="block text-xs font-medium text-slate-700">
                2. 多台平板自動同步頻率
              </label>
              <select
                id="poll-interval"
                value={draft.pollIntervalSec}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, pollIntervalSec: Number(e.target.value) }))
                }
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
              >
                <option value={4}>每 4 秒自動同步（現場高頻簽到推薦）</option>
                <option value={5}>每 5 秒自動同步（系統預設）</option>
                <option value={8}>每 8 秒自動同步（一般會議推薦）</option>
                <option value={15}>每 15 秒自動同步（省電模式）</option>
                <option value={0}>僅於操作後與手動按鈕同步</option>
              </select>
            </div>
          </div>

          {/* Collapsible Advanced Section: Inspect / Override Flow URLs */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70">
            <button
              type="button"
              onClick={() => setShowAdvancedUrls((v) => !v)}
              aria-expanded={showAdvancedUrls}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-medium text-slate-700 transition-colors hover:text-slate-900"
            >
              <span className="inline-flex items-center gap-2">
                {showAdvancedUrls ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <Settings2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                進階設定：檢視／覆寫流程 HTTP URL
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  customOverridesActive
                    ? 'bg-blue-100 text-blue-800'
                    : defaultsConfigured
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {customOverridesActive
                  ? '已使用自訂覆寫網址'
                  : defaultsConfigured
                    ? '使用系統預設常數'
                    : '尚未配置預設常數'}
              </span>
            </button>

            {showAdvancedUrls && (
              <div className="space-y-4 border-t border-slate-200 px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] leading-relaxed text-slate-500">
                  <p>
                    欄位留空時會自動採用系統預設常數（<code className="font-mono">VITE_READ_FLOW_URL</code> /{' '}
                    <code className="font-mono">VITE_WRITE_FLOW_URL</code> 或{' '}
                    <code className="font-mono">src/utils/cloudSync.ts</code>）。僅需測試或臨時切換端點時再手動覆寫。
                  </p>
                  {customOverridesActive && (
                    <button
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, readUrl: '', writeUrl: '' }))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      還原預設常數
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="read-flow-url" className="block text-xs font-medium text-slate-700">
                        讀取流程 HTTP URL（Read Flow）
                      </label>
                      <span
                        className={`text-[11px] ${
                          DEFAULT_READ_FLOW_URL ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {DEFAULT_READ_FLOW_URL ? '預設常數已設定' : '預設常數為空'}
                      </span>
                    </div>
                    <input
                      id="read-flow-url"
                      type="url"
                      value={draft.readUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, readUrl: e.target.value }))}
                      placeholder={
                        DEFAULT_READ_FLOW_URL
                          ? '已設定系統預設常數（留空即自動採用）'
                          : 'https://prod-xx.eastasia.logic.azure.com:443/workflows/...'
                      }
                      className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="write-flow-url" className="block text-xs font-medium text-slate-700">
                        寫入流程 HTTP URL（Write Flow）
                      </label>
                      <span
                        className={`text-[11px] ${
                          DEFAULT_WRITE_FLOW_URL ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {DEFAULT_WRITE_FLOW_URL ? '預設常數已設定' : '預設常數為空'}
                      </span>
                    </div>
                    <input
                      id="write-flow-url"
                      type="url"
                      value={draft.writeUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, writeUrl: e.target.value }))}
                      placeholder={
                        DEFAULT_WRITE_FLOW_URL
                          ? '已設定系統預設常數（留空即自動採用）'
                          : 'https://prod-xx.eastasia.logic.azure.com:443/workflows/...'
                      }
                      className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs leading-relaxed ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {testResult.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyQuickLink()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'quicklink' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                複製平板快速連線網址
              </button>

              {config.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    setDraft((d) => ({ ...d, enabled: false }));
                    setTestResult(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
                >
                  <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                  切回本機模式
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isTesting}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isTesting ? (
                <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-4 w-4" aria-hidden="true" />
              )}
              {isTesting ? '連線測試中…' : '測試並啟用 SharePoint 同步'}
            </button>
          </div>
        </form>
      </section>

      {/* Section 2: Interactive Step-by-Step Company Setup Blueprint */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              公司環境建置指南（SharePoint ＋ Power Automate ＋ GitHub Pages）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              免 IT 應用程式註冊，照著以下四個分頁依序建立清單與流程即可完成串接。
            </p>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'sharepoint', label: '1. SharePoint 清單' },
                { id: 'read', label: '2. 讀取流程' },
                { id: 'write', label: '3. 寫入流程' },
                { id: 'github', label: '4. GitHub Pages' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGuideTab(tab.id)}
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  guideTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Guide Tab 1: SharePoint Lists */}
        {guideTab === 'sharepoint' && (
          <div className="mt-5 space-y-6">
            <div className="flex items-start gap-3 text-xs leading-relaxed text-slate-600">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#1e3a5f]" aria-hidden="true" />
              <p>
                請在公司的 SharePoint 網站建立以下 <strong>2 張空白清單</strong>。
                <strong>強烈建議建立欄位時先輸入下表的英文欄名</strong>（避免 SharePoint 產生亂碼內部名稱），建好後若想在 SharePoint 介面顯示中文，再重新命名即可。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Table 1: Meetings */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  清單 A：Meetings（會議主檔）
                </h3>
                <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="px-3 py-2">欄位名稱</th>
                        <th className="px-3 py-2">類型</th>
                        <th className="px-3 py-2">用途</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[
                        ['Title', '內建（單行文字）', '會議名稱'],
                        ['MeetingCode', '單行文字', '會議唯一編號'],
                        ['MeetingDate', '單行文字', '會議日期（YYYY-MM-DD）'],
                        ['MeetingTime', '單行文字', '會議時間'],
                        ['Location', '單行文字', '會議地點'],
                        ['Host', '單行文字', '主持人'],
                        ['Organizer', '單行文字', '主辦單位'],
                        ['Notes', '多行文字（純文字）', '會議備註'],
                        ['DocAccessEnabled', '單行文字', '是否開放文件閱讀（true / false）'],
                        ['DocAccessEnd', '單行文字', '文件存取截止時間（YYYY-MM-DDTHH:mm）'],
                        ['DocWatermarkEnabled', '單行文字', '是否疊加個人浮水印（true / false）'],
                        ['MeetingStatus', '單行文字', '選填：active / archived（後臺封存用）'],
                      ].map(([col, type, desc]) => (
                        <tr key={col}>
                          <td className="px-3 py-2 font-mono font-medium text-slate-900">{col}</td>
                          <td className="px-3 py-2 text-slate-600">{type}</td>
                          <td className="px-3 py-2 text-slate-600">{desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Table 2: Attendees */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  清單 B：Attendees（人員與簽到紀錄）
                </h3>
                <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="px-3 py-2">欄位名稱</th>
                        <th className="px-3 py-2">類型</th>
                        <th className="px-3 py-2">用途</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[
                        ['Title', '內建（單行文字）', '與會人員姓名'],
                        ['AttendeeCode', '單行文字', '人員唯一編號'],
                        ['MeetingCode', '單行文字', '所屬會議編號'],
                        ['Unit', '單行文字', '所屬單位'],
                        ['JobTitle', '單行文字', '職稱（選填）'],
                        ['CheckStatus', '單行文字', 'pending / checked_in / leave / absent'],
                        ['StatusNote', '單行文字', '請假或未到事由'],
                        ['CheckedInAt', '單行文字', '報到或異動時間'],
                        ['SignatureData', '多行文字（純文字）', '手寫簽名 PNG（已自動壓縮 <20KB）'],
                        ['IsWalkIn', '單行文字', '是否現場補登（true / false）'],
                      ].map(([col, type, desc]) => (
                        <tr key={col}>
                          <td className="px-3 py-2 font-mono font-medium text-slate-900">{col}</td>
                          <td className="px-3 py-2 text-slate-600">{type}</td>
                          <td className="px-3 py-2 text-slate-600">{desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Optional Document Library C: MeetingDocs */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                文件庫 C（選用，啟用雲端 PDF 會議文件時建立）：MeetingDocs
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                建立 1 個 SharePoint 文件庫並新增以下欄位，供存放各場會議之線上閱讀 PDF 文件。
              </p>
              <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3 py-2">欄位名稱</th>
                      <th className="px-3 py-2">類型</th>
                      <th className="px-3 py-2">用途</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['DocId', '單行文字', '文件唯一代碼'],
                      ['MeetingCode', '單行文字', '所屬會議編號'],
                      ['Title', '內建（單行文字）', '文件顯示標題'],
                      ['FileName', '單行文字', '原始 PDF 檔名'],
                      ['FileSize', '數字', '檔案大小（Bytes）'],
                      ['PageCount', '數字', 'PDF 頁數'],
                      ['UploadedAt', '單行文字', '上傳時間'],
                    ].map(([col, type, desc]) => (
                      <tr key={col}>
                        <td className="px-3 py-2 font-mono font-medium text-slate-900">{col}</td>
                        <td className="px-3 py-2 text-slate-600">{type}</td>
                        <td className="px-3 py-2 text-slate-600">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Guide Tab 2: Read Flow */}
        {guideTab === 'read' && (
          <div className="mt-5 space-y-5 text-xs leading-relaxed text-slate-700">
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                建立即時雲端流程 → 略過 → 觸發程序選 <strong>「收到 HTTP 要求時」</strong>：
                「誰可以觸發流程?」選 <strong>任何人</strong>，方法為 POST，並將下方 JSON 結構描述貼入「要求本文 JSON 結構描述」。
              </li>
              <li>
                新增 <strong>「條件 (Condition)」</strong>：檢查 <code>passcode</code> 等於您自訂的公司通行碼。
                <br />
                「若否」分支加入 <strong>「回應 (Response)」</strong>，狀態碼填 <code>401</code>，本文填 <code>{`{"error":"通行碼錯誤"}`}</code>。
              </li>
              <li>
                「若是」分支依序加入兩個 SharePoint <strong>「取得項目 (Get items)」</strong>：
                <br />
                ① 重新命名為 <code>取得項目_會議</code>，選取清單 <strong>Meetings</strong>（建議在設定開啟分頁，上限設 5000）。
                <br />
                ② 重新命名為 <code>取得項目_人員</code>，選取清單 <strong>Attendees</strong>（同樣開啟分頁上限 5000）。
              </li>
              <li>
                最後加入 <strong>「回應 (Response)」</strong>：狀態碼填 <code>200</code>，本文貼入下方 JSON 即可存檔，複製產生的 <strong>HTTP URL</strong> 設定至 <code>.env</code> 的 <code>VITE_READ_FLOW_URL</code>（或 <code>src/utils/cloudSync.ts</code> 預設常數）。
              </li>
            </ol>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">觸發程序 JSON 結構描述</span>
                  <button
                    type="button"
                    onClick={() => void copyText('readSchema', READ_TRIGGER_SCHEMA, '讀取流程 JSON 結構')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1e3a5f] hover:underline"
                  >
                    {copiedKey === 'readSchema' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    複製
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-700">
                  {READ_TRIGGER_SCHEMA}
                </pre>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">回應 (Response) 本文範例</span>
                  <button
                    type="button"
                    onClick={() => void copyText('readResp', READ_RESPONSE_BODY, '讀取回應 JSON')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1e3a5f] hover:underline"
                  >
                    {copiedKey === 'readResp' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    複製
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-700">
                  {READ_RESPONSE_BODY}
                </pre>
              </div>
            </div>

            {/* Optional Document Library C: MeetingDocs */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                文件庫 C（選用，啟用雲端 PDF 會議文件時建立）：MeetingDocs
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                建立 1 個 SharePoint 文件庫並新增以下欄位，供存放各場會議之線上閱讀 PDF 文件。
              </p>
              <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3 py-2">欄位名稱</th>
                      <th className="px-3 py-2">類型</th>
                      <th className="px-3 py-2">用途</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['DocId', '單行文字', '文件唯一代碼'],
                      ['MeetingCode', '單行文字', '所屬會議編號'],
                      ['Title', '內建（單行文字）', '文件顯示標題'],
                      ['FileName', '單行文字', '原始 PDF 檔名'],
                      ['FileSize', '數字', '檔案大小（Bytes）'],
                      ['PageCount', '數字', 'PDF 頁數'],
                      ['UploadedAt', '單行文字', '上傳時間'],
                    ].map(([col, type, desc]) => (
                      <tr key={col}>
                        <td className="px-3 py-2 font-mono font-medium text-slate-900">{col}</td>
                        <td className="px-3 py-2 text-slate-600">{type}</td>
                        <td className="px-3 py-2 text-slate-600">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Guide Tab 3: Write Flow */}
        {guideTab === 'write' && (
          <div className="mt-5 space-y-5 text-xs leading-relaxed text-slate-700">
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                建立第二條流程 → 觸發程序選 <strong>「收到 HTTP 要求時」</strong>（誰可以觸發：<strong>任何人</strong>），將下方 JSON 結構描述貼入。
              </li>
              <li>
                同樣先加一道 <strong>「條件」</strong> 驗證 <code>passcode</code>（不符回傳 401）。
              </li>
              <li>
                「若是」分支加入 <strong>「切換 (Switch)」</strong>，切換對象選 <code>action</code>，建立以下 5 個案例（Case）：
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-600">
                  <li>
                    <code>upsert_meeting</code>：若 <code>spItemId &gt; 0</code> 則對 <strong>Meetings</strong> 執行「更新項目」，否則「建立項目」，最後「回應」<code>200</code> 並回傳 <code>{`{"ok":true,"spItemId": 剛建立或更新的ID}`}</code>。
                  </li>
                  <li>
                    <code>upsert_attendee</code>（涵蓋簽名報到、請假、未到、編輯與現場補登）：若 <code>spItemId &gt; 0</code> 則對 <strong>Attendees</strong> 執行「更新項目」，否則「建立項目」，最後「回應」<code>200</code> 並回傳 <code>spItemId</code>。
                  </li>
                  <li>
                    <code>import_attendees</code>：若 <code>mode</code> 等於 <code>replace</code>，先「取得項目」篩選 <code>MeetingCode eq '...'</code> 並逐筆刪除舊名單；接著對 <code>attendees</code> 陣列用「套用到每個項目」逐筆於 <strong>Attendees</strong>「建立項目」，最後「回應」<code>200</code>。
                  </li>
                  <li>
                    <code>delete_attendee</code>：依 <code>spItemId</code> 對 <strong>Attendees</strong> 執行「刪除項目」，最後「回應」<code>200</code>。
                  </li>
                  <li>
                    <code>delete_meeting</code>：依 <code>spItemId</code> 刪除 <strong>Meetings</strong> 項目（並刪除同 <code>MeetingCode</code> 的人員），最後「回應」<code>200</code>。
                  </li>
                  <li>
                    <code>upload_doc</code>（會議 PDF 上傳）：以 <code>base64ToBinary(triggerBody()?['contentBase64'])</code> 在文件庫 <strong>MeetingDocs</strong>「建立檔案」，再「更新檔案屬性」填入 <code>DocId</code>、<code>MeetingCode</code> 等欄位，最後回傳 <code>spItemId</code>。
                  </li>
                  <li>
                    <code>delete_doc</code>（刪除文件）：依 <code>spItemId</code> 刪除 <strong>MeetingDocs</strong> 檔案並回應 <code>200</code>。
                  </li>
                  <li>
                    <code>get_doc</code>（防過期讀取 PDF）：先查詢該 <code>meetingCode</code> 會議之 <code>DocAccessEnabled</code> 與 <code>DocAccessEnd</code>，若已關閉或已超過目前時間則直接回應 <code>403</code>；若仍在期限內則「取得檔案內容」並回應 <code>200</code>（<code>{`{"ok":true,"fileContent": ...}`}</code>）。
                  </li>
                </ul>
              </li>
              <li>
                存檔後複製 <strong>HTTP URL</strong> 設定至 <code>.env</code> 的 <code>VITE_WRITE_FLOW_URL</code>（或 <code>src/utils/cloudSync.ts</code> 預設常數），使用者開啟網站時僅需輸入「公司通行碼」即可完成連線！
              </li>
            </ol>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">寫入流程觸發程序 JSON 結構描述</span>
                <button
                  type="button"
                  onClick={() => void copyText('writeSchema', WRITE_TRIGGER_SCHEMA, '寫入流程 JSON 結構')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1e3a5f] hover:underline"
                >
                  {copiedKey === 'writeSchema' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  複製完整 Schema
                </button>
              </div>
              <pre className="mt-2 max-h-60 overflow-auto font-mono text-[11px] text-slate-700">
                {WRITE_TRIGGER_SCHEMA}
              </pre>
            </div>

            {/* Optional Document Library C: MeetingDocs */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                文件庫 C（選用，啟用雲端 PDF 會議文件時建立）：MeetingDocs
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                建立 1 個 SharePoint 文件庫並新增以下欄位，供存放各場會議之線上閱讀 PDF 文件。
              </p>
              <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3 py-2">欄位名稱</th>
                      <th className="px-3 py-2">類型</th>
                      <th className="px-3 py-2">用途</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['DocId', '單行文字', '文件唯一代碼'],
                      ['MeetingCode', '單行文字', '所屬會議編號'],
                      ['Title', '內建（單行文字）', '文件顯示標題'],
                      ['FileName', '單行文字', '原始 PDF 檔名'],
                      ['FileSize', '數字', '檔案大小（Bytes）'],
                      ['PageCount', '數字', 'PDF 頁數'],
                      ['UploadedAt', '單行文字', '上傳時間'],
                    ].map(([col, type, desc]) => (
                      <tr key={col}>
                        <td className="px-3 py-2 font-mono font-medium text-slate-900">{col}</td>
                        <td className="px-3 py-2 text-slate-600">{type}</td>
                        <td className="px-3 py-2 text-slate-600">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Guide Tab 4: GitHub Pages */}
        {guideTab === 'github' && (
          <div className="mt-5 space-y-4 text-xs leading-relaxed text-slate-700">
            <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <div>
                <p className="font-semibold text-slate-900">已內建 GitHub Pages 自動部署設定檔</p>
                <p className="mt-1 text-slate-600">
                  專案根目錄已加入 <code>.github/workflows/deploy-pages.yml</code> 與相對路徑打包設定。您只需照以下 3 步就能正式上線：
                </p>
              </div>
            </div>

            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                在 GitHub 建立一個新的儲存庫（Repository），將本專案程式碼推送至 <code>main</code> 分支。
              </li>
              <li>
                進入該儲存庫的 <strong>Settings → Secrets and variables → Actions</strong>，新增 <code>VITE_READ_FLOW_URL</code> 與 <code>VITE_WRITE_FLOW_URL</code> 兩筆 Repository Secrets；再到 <strong>Settings → Pages</strong> 將 Source 改選為 <strong>「GitHub Actions」</strong>。
              </li>
              <li>
                等待約 1 分鐘自動部署完成，開啟您的 <code>https://&lt;帳號&gt;.github.io/&lt;專案名&gt;/</code> 網址，首次開啟時只需輸入「<strong>公司通行碼</strong>」即可自動完成連線；其他報到平板也可直接打開「<strong>平板快速連線網址</strong>」免輸入通行碼 1 秒完成配對！
              </li>
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
