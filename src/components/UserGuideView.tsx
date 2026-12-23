import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  KeyRound,
  Lock,
  PlusSquare,
  Printer,
  QrCode,
  Search,
  Share,
  ShieldCheck,
  Smartphone,
  Tablet,
  Upload,
  UserCheck,
  Users,
  Utensils,
  WifiOff,
} from 'lucide-react';
import type { WorkspaceTab } from '../types/meeting';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UserGuideViewProps {
  isAdminMode?: boolean;
  isSuperAdmin?: boolean;
  onNavigate: (tab: WorkspaceTab, subTab?: 'records' | 'cloud') => void;
  onOpenAdminUnlock?: () => void;
}

type GuideRoleFilter = 'all' | 'organizer' | 'staff' | 'attendee' | 'faq';

interface FaqItem {
  q: string;
  a: string;
  tag: string;
}

const FAQ_LIST: FaqItem[] = [
  {
    tag: '現場斷網',
    q: '會議室 Wi-Fi 突然斷線怎麼辦？已經簽好的名字會不見嗎？',
    a: '不會遺失！公用平板、管理櫃檯與手機自助三端皆內建「斷網離線暫存補傳（IndexedDB）」。斷線時頁首會亮起琥珀色「目前離線 · 自動暫存」與「待補傳 N 筆」，現場可照常簽名與現場補登；就算不小心重新整理網頁，名單與簽名依然會從本機快取還原。網路一恢復便會自動補傳至 SharePoint。',
  },
  {
    tag: '管理模式',
    q: '「簽到模式」和「管理模式」有什麼差別？雲端連線設定在哪裡？',
    a: '為了讓公開頁面最乾淨簡潔，系統預設開啟為「簽到模式」，僅顯示現場簽到、今日議程與附件、使用手冊與右上角「管理模式」鎖定按鈕；若承辦人需要建立／編輯會議、設定議程與上傳 PDF、匯入名單、匯出報表或調整雲端連線設定，請點右上角「管理模式」輸入通行碼解鎖（關閉分頁將自動重新鎖定）。',
  },
  {
    tag: '首次連線',
    q: '第一次開啟網頁跳出「請輸入公司通行碼」要填什麼？換電腦還要重輸嗎？',
    a: '請輸入承辦單位提供的公司內部通行碼即可自動連線 SharePoint（流程網址已由系統預先內建，無須手動貼長網址）。驗證通過後該裝置會自動記住，下次開啟免再輸入；若透過承辦人分享的「會議 QR Code」掃碼簽到，則完全免輸入通行碼，且關閉分頁即自動清除暫存憑證。',
  },
  {
    tag: '代理出席',
    q: '如果長官或同仁臨時指派別人「代理出席」，該怎麼簽到？',
    a: '點選「原本受邀人」的姓名進入簽名頁後，勾選上方的「由他人代理出席（代簽）」，填入代理人姓名（與選填職稱／部門），再由代理人手寫簽名送出即可。代理出席會自動計入實到人數與出席率，且 PDF 簽到冊、Excel 報表與會議文件浮水印都會清楚標註代理資訊。',
  },
  {
    tag: '名單搜尋',
    q: '名單人數很多，怎麼最快找到自己或貴賓？找不到名字怎麼辦？',
    a: '管理櫃檯、手機自助與公用平板三端的搜尋框皆支援輸入「姓名」、「員工編號」或「單位」即時篩選。若臨時出席者不在預先名單上，直接點「現場補登」填寫姓名與單位即可立即加入並手寫簽名。',
  },
  {
    tag: '餐飲資訊',
    q: '為什麼有些會議簽到後會顯示餐飲領取資訊，有些沒有？',
    a: '系統採智慧隱藏設計：只有承辦人在「會議與名單設定」填寫了「餐飲資訊」或在名單中標註了個人「餐點（葷食／素食／不需用餐／自訂）」時，手機簽到成功回執與工作人員櫃檯才會自動顯示餐飲卡片；若該場無供餐則完全隱藏，保持畫面簡潔。',
  },
  {
    tag: '議程與附件',
    q: '為什麼議程文字可以直接看，但投影片／附件 PDF 點不開或提示需要簽到？',
    a: '系統將「文字議程」設為免簽名即可預覽，方便同仁會前掌握流程；而所有 PDF（簡報投影片、會議附件、會議議程 PDF）皆受三道資安保護：① 須先完成手寫簽到才能解鎖（已在平板簽過名者可點「選取本人姓名解鎖」）；② 超過「文件存取截止時間」或承辦人按下「立即關閉」後強制收回權限；③ 純畫布閱讀帶個人浮水印，不提供下載與列印，投影片支援左右滑動換頁。',
  },
  {
    tag: '例行會議',
    q: '每週或每月的例行會議名單幾乎一樣，每次都要重新匯入 Excel 嗎？',
    a: '不用！直接在上方會議列或「後臺管理」歷史紀錄中點擊「複製會議」，修改新會議名稱、日期與時間（可選是否帶入上次的現場補登人員），系統就會沿用原本的地點、主持人、餐飲說明與全部名單（含員工編號與餐點偏好），並自動清空舊簽名，5 秒即可建好新場次。',
  },
  {
    tag: '公用平板',
    q: '公用平板簽到模式要怎麼退出回到管理畫面？',
    a: '為避免現場與會者誤觸後台或看到其他場次名單，雲端模式下點擊平板右上角「退出公用模式」時，會跳出安全鎖要求工作人員輸入「公司通行碼」驗證，通過後即可返回完整管理介面。',
  },
  {
    tag: '簽名更正',
    q: '如果不小心簽錯格或筆跡寫壞了，可以修改嗎？',
    a: '書寫過程中可隨時按簽名板下方的「復原一筆」或「清除重簽」。送出後若需更正，點選該姓名後按「重新簽名」（需二次確認防誤蓋）即可重簽；若簽錯別人的格子，請由現場工作人員於管理端點「取消報到」即可將狀態重設為待報到。',
  },
  {
    tag: '多單位隔離',
    q: '分享給公司其他單位使用時，會不會看到彼此的會議或不小心改到別單位的簽到資料？',
    a: '不會！系統採用雲端後端分艙隔離設計，各單位持有各自的「單位專屬通行碼」。一般單位登入時，雲端只會回傳該單位自己的會議、名單與文件，完全看不到也改不到其他單位資料；唯有「總管理員」能跨單位檢視、篩選與管理全部會議，且系統會自動禁止將總管理員通行碼嵌入 QR Code，防止密碼外流。',
  },
  {
    tag: 'Excel 匯入',
    q: '匯入名單支援哪些檔案格式？為什麼不支援舊版 .xls？',
    a: '基於資訊安全防護，系統採用新版 ExcelJS 引擎，支援「.xlsx」與「.csv」檔案（單檔上限 10 MB），並自動防範 Excel 公式注入攻擊。建議直接點擊「下載 Excel 匯入範本」，範本已預設好「姓名、員工編號、單位、職稱、餐點」標準格式。',
  },
];

export function UserGuideView({
  isAdminMode = false,
  isSuperAdmin = false,
  onNavigate,
  onOpenAdminUnlock,
}: UserGuideViewProps) {
  const [roleFilter, setRoleFilter] = useState<GuideRoleFilter>('all');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalledStandalone, setIsInstalledStandalone] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsInstalledStandalone(standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      setIsInstalledStandalone(true);
    }
  };

  const showSection = (roles: GuideRoleFilter[]) =>
    roleFilter === 'all' || roles.includes(roleFilter);

  const roleTabs: Array<{ id: GuideRoleFilter; label: string; sub: string }> = [
    { id: 'all', label: '完整手冊', sub: '全部章節' },
    { id: 'organizer', label: '會議承辦人', sub: '會前準備・會後歸檔' },
    { id: 'staff', label: '現場工作人員', sub: '報到櫃檯・公用平板' },
    { id: 'attendee', label: '與會同仁', sub: '手機掃碼・線上讀檔' },
    { id: 'faq', label: '常見問題 FAQ', sub: `${FAQ_LIST.length} 題解答` },
  ];

  return (
    <div className="space-y-6 pb-8">
      {/* Hero Banner */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-[#1e3a5f] via-[#234570] to-[#152a46] px-6 py-7 text-white sm:px-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-sky-100">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                玄墨議錄 · 全角色圖文操作手冊
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                3 分鐘快速上手「玄墨議錄」會議手寫簽到系統
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-200">
                本手冊依「會議承辦人」、「現場工作人員」與「與會同仁」三種角色圖解說明，涵蓋會前名單與文件設定、手機掃碼與公用平板簽到、代理出席、斷網離線暫存補傳、餐飲資訊與會後 PDF／Excel 歸檔。
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-[#1e3a5f] shadow-xs transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                列印／另存 PDF 手冊
              </button>
              <button
                type="button"
                onClick={() => (isAdminMode ? onNavigate('setup') : onOpenAdminUnlock?.())}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
              >
                {isAdminMode ? '前往設定會議' : '解鎖管理模式'}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Role Filter Bar */}
        <div className="no-print flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-8">
          <span className="mr-1 text-xs font-semibold text-slate-500">依角色瀏覽：</span>
          {roleTabs.map((tab) => {
            const active = roleFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`hidden text-[11px] font-normal sm:inline ${
                    active ? 'text-sky-200' : 'text-slate-400'
                  }`}
                >
                  · {tab.sub}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Panoramic System Workflow Diagram (SVG) */}
      {showSection(['organizer', 'staff', 'attendee']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">系統全景流程圖</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                一張圖看懂會前準備、現場三軌並行簽到與會後自動歸檔的完整動線
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              SharePoint 多機即時同步 ＋ 斷網離線暫存保護
            </span>
          </div>

          <div className="mt-5 overflow-x-auto">
            <svg
              viewBox="0 0 960 235"
              role="img"
              aria-label="玄墨議錄系統全景流程圖：會前準備、現場三軌簽到、雲端同步、會後歸檔"
              className="mx-auto h-auto w-full min-w-[680px] max-w-[960px]"
            >
              <defs>
                <marker
                  id="guide-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
                </marker>
              </defs>

              {/* Stage 1: Pre-Meeting */}
              <rect x="10" y="20" width="205" height="190" rx="14" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
              <rect x="10" y="20" width="205" height="36" rx="14" fill="#1e3a5f" />
              <rect x="10" y="42" width="205" height="14" fill="#1e3a5f" />
              <text x="112" y="43" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                ① 會前準備（承辦人）
              </text>
              <g fontSize="11.5" fill="#334155">
                <rect x="24" y="68" width="177" height="28" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="34" y="86">新建或「一鍵複製」會議</text>
                <rect x="24" y="103" width="177" height="28" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="34" y="121">匯入 Excel 名單＋員工編號</text>
                <rect x="24" y="138" width="177" height="28" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="34" y="156">上傳 PDF 文件與餐飲說明</text>
                <rect x="24" y="173" width="177" height="28" rx="7" fill="#eff6ff" stroke="#bfdbfe" />
                <text x="34" y="191" fill="#1e3a5f" fontWeight="600">產出專屬 QR Code／海報</text>
              </g>

              {/* Arrow 1 -> 2 */}
              <line x1="215" y1="115" x2="255" y2="115" stroke="#64748b" strokeWidth="2" markerEnd="url(#guide-arrow)" />

              {/* Stage 2: Three Check-In Channels */}
              <rect x="260" y="20" width="260" height="190" rx="14" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
              <rect x="260" y="20" width="260" height="36" rx="14" fill="#0f766e" />
              <rect x="260" y="42" width="260" height="14" fill="#0f766e" />
              <text x="390" y="43" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                ② 會議現場（三軌並行簽到）
              </text>
              <g fontSize="11.5" fill="#1e293b">
                <rect x="274" y="68" width="232" height="40" rx="8" fill="#ffffff" stroke="#99f6e4" />
                <text x="286" y="85" fontWeight="700" fill="#0f766e">📱 手機掃碼自助簽到</text>
                <text x="286" y="101" fontSize="10.5" fill="#64748b">找姓名/員編 → 簽名 → 看餐飲與 PDF</text>

                <rect x="274" y="114" width="232" height="40" rx="8" fill="#ffffff" stroke="#fde68a" />
                <text x="286" y="131" fontWeight="700" fill="#92400e">📲 公用平板簽到模式（Kiosk）</text>
                <text x="286" y="147" fontSize="10.5" fill="#64748b">大畫布 3 秒換下一位・斷網離線暫存</text>

                <rect x="274" y="160" width="232" height="40" rx="8" fill="#ffffff" stroke="#cbd5e1" />
                <text x="286" y="177" fontWeight="700" fill="#1e3a5f">💻 工作人員報到櫃檯</text>
                <text x="286" y="193" fontSize="10.5" fill="#64748b">請假/未到・代理登記・文件權限控管</text>
              </g>

              {/* Arrow 2 -> 3 */}
              <line x1="520" y1="115" x2="560" y2="115" stroke="#64748b" strokeWidth="2" markerEnd="url(#guide-arrow)" />

              {/* Stage 3: Cloud Sync + Offline Guard */}
              <rect x="565" y="46" width="150" height="138" rx="14" fill="#eff6ff" stroke="#93c5fd" strokeWidth="1.5" />
              <text x="640" y="75" textAnchor="middle" fill="#1e3a5f" fontSize="13" fontWeight="700">
                ☁️ 雲端即時同步
              </text>
              <text x="640" y="96" textAnchor="middle" fill="#334155" fontSize="11">
                SharePoint 清單
              </text>
              <text x="640" y="113" textAnchor="middle" fill="#64748b" fontSize="10.5">
                多台裝置每 5 秒同步
              </text>
              <rect x="579" y="128" width="122" height="42" rx="8" fill="#fffbeb" stroke="#fcd34d" />
              <text x="640" y="145" textAnchor="middle" fill="#92400e" fontSize="10.5" fontWeight="700">
                斷網自動暫存本機
              </text>
              <text x="640" y="161" textAnchor="middle" fill="#b45309" fontSize="10">
                連網後自動 FIFO 補傳
              </text>

              {/* Arrow 3 -> 4 */}
              <line x1="715" y1="115" x2="755" y2="115" stroke="#64748b" strokeWidth="2" markerEnd="url(#guide-arrow)" />

              {/* Stage 4: Post-Meeting Export */}
              <rect x="760" y="20" width="190" height="190" rx="14" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
              <rect x="760" y="20" width="190" height="36" rx="14" fill="#334155" />
              <rect x="760" y="42" width="190" height="14" fill="#334155" />
              <text x="855" y="43" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                ③ 會後歸檔與統計
              </text>
              <g fontSize="11.5" fill="#334155">
                <rect x="774" y="68" width="162" height="34" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="784" y="89" fontWeight="600" fill="#1e3a5f">📄 241 DPI PDF 簽到冊</text>
                <rect x="774" y="109" width="162" height="34" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="784" y="130" fontWeight="600" fill="#15803d">📊 Excel 報表＋餐點統計</text>
                <rect x="774" y="150" width="162" height="50" rx="7" fill="#ffffff" stroke="#e2e8f0" />
                <text x="784" y="170" fontWeight="600" fill="#475569">🗂️ 後臺封存與年度總表</text>
                <text x="784" y="187" fontSize="10" fill="#64748b">文件逾期自動收回存取權</text>
              </g>
            </svg>
          </div>
        </section>
      )}

      {/* Chapter 1: First-Time Passcode Login */}
      {showSection(['organizer', 'staff']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] font-mono text-sm font-bold text-white">
                01
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">首次開啟：輸入「公司通行碼」連線雲端</h2>
                <p className="text-xs text-slate-500">對象：會議承辦人、現場工作人員（每台裝置僅需輸入一次）</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin', 'cloud')}
              className="no-print inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-slate-50"
            >
              前往後臺管理 → 雲端連線
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            {/* Steps Text */}
            <ol className="space-y-3 text-sm text-slate-700 lg:col-span-7">
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f]/10 font-mono text-xs font-bold text-[#1e3a5f]">
                  1
                </span>
                <div>
                  <p className="font-semibold text-slate-900">開啟網頁自動跳出驗證視窗</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    系統已預先內建公司 SharePoint 雲端端點，一般同仁完全不需要貼上複雜的網址，只要輸入<strong>公司通行碼</strong>並按下驗證即可同步所有會議。
                  </p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f]/10 font-mono text-xs font-bold text-[#1e3a5f]">
                  2
                </span>
                <div>
                  <p className="font-semibold text-slate-900">預設為極簡「簽到模式」，承辦功能收於「管理模式」</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    一般開啟網頁即進入乾淨的「<strong>簽到模式</strong>」；若需建會議、匯入名單、看報表或調整「<strong>後臺管理 → 雲端連線設定</strong>」，請點右上角「<strong>管理模式</strong>」輸入通行碼解鎖，用完可隨時點「返回簽到模式」鎖定。
                  </p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f]/10 font-mono text-xs font-bold text-[#1e3a5f]">
                  3
                </span>
                <div>
                  <p className="font-semibold text-slate-900">單機練習可選「暫以本機模式使用」</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    若想先練習匯入名單、手寫簽名或測試 PDF 匯出，可點「暫以本機模式使用」，不會影響公司正式 SharePoint 資料。
                  </p>
                </div>
              </li>
            </ol>

            {/* UI Illustration Mockup */}
            <div className="lg:col-span-5" aria-hidden="true">
              <div className="rounded-2xl border border-slate-200 bg-slate-100/80 p-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1e3a5f] text-white">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">輸入公司通行碼以啟用雲端同步</p>
                      <p className="text-[10px] text-emerald-700">✓ 已使用系統預設雲端端點</p>
                    </div>
                  </div>
                  <div className="mt-3 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-500">
                    ••••••••••••
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">暫以本機模式使用</span>
                    <span className="rounded-lg bg-[#1e3a5f] px-3 py-1.5 text-[11px] font-semibold text-white">
                      驗證並啟用雲端同步
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-center text-[11px] text-slate-500">
                  示意圖：首次開啟僅需輸入一次公司通行碼
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 2: Pre-Meeting Setup (Organizer) */}
      {showSection(['organizer']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] font-mono text-sm font-bold text-white">
                02
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">會前準備：建會議、匯名單、傳文件、產 QR Code</h2>
                <p className="text-xs text-slate-500">對象：會議承辦人（停留在設定頁編輯時會自動暫停背景刷新，不怕資料被洗掉）</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('setup')}
              className="no-print inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-slate-50"
            >
              前往會議與名單設定
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Card 2A: Create / Clone + Catering */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Copy className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  步驟 1：新建或「一鍵複製」例行會議 ＋ 設定餐飲資訊
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  點頂部「<strong>新建會議</strong>」或針對每週／每月例行會議點「<strong>複製會議</strong>」（自動沿用名單、員工編號、餐點與地點並清空舊簽名）。若有供餐，可於「<strong>餐飲資訊</strong>」填寫領取時間與地點，與會者簽到後就會自動看到。
                </p>
              </div>
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-2">
                  <span className="rounded bg-slate-100 px-2 py-1 font-medium text-slate-700">+ 新建會議</span>
                  <span className="rounded border border-[#1e3a5f]/30 bg-[#1e3a5f]/5 px-2 py-1 font-semibold text-[#1e3a5f]">
                    ❐ 複製會議
                  </span>
                  <span className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">
                    編輯中已暫停自動刷新
                  </span>
                </div>
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-amber-950">
                  <Utensils className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span className="truncate">餐飲資訊：會後 12:00 於報到處領取便當與茶飲</span>
                </div>
              </div>
            </div>

            {/* Card 2B: Excel Template & Roster Import */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  步驟 2：下載新版 Excel 範本匯入名單（含員工編號與餐點）
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  點擊「<strong>下載 Excel 匯入範本</strong>」，依序填入<strong>姓名、員工編號、單位、職稱、餐點</strong>後拖曳上傳（支援 `.xlsx` / `.csv`，上限 10 MB，可選「覆蓋」或「追加」），亦可批次貼上或逐筆行內編輯；上方會即時統計葷／素／不需用餐份數。
                </p>
              </div>
              <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white text-[11px]" aria-hidden="true">
                <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700">
                  <span>姓名</span>
                  <span>員工編號</span>
                  <span>單位</span>
                  <span>職稱</span>
                  <span>餐點</span>
                </div>
                <div className="divide-y divide-slate-100 px-2.5">
                  <div className="grid grid-cols-5 py-1.5 text-slate-700">
                    <span className="font-medium">王小明</span>
                    <span className="font-mono text-slate-500">A01024</span>
                    <span>資訊部</span>
                    <span className="text-slate-500">工程師</span>
                    <span className="text-amber-700">葷食</span>
                  </div>
                  <div className="grid grid-cols-5 py-1.5 text-slate-700">
                    <span className="font-medium">林美華</span>
                    <span className="font-mono text-slate-500">A01088</span>
                    <span>企劃部</span>
                    <span className="text-slate-500">經理</span>
                    <span className="text-emerald-700">素食</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2C: PDF Meeting Docs */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  步驟 3：建立會議議程與上傳分類 PDF（選用）
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  可逐項建立<strong>文字議程</strong>（免簽名可先預覽，亦可關聯特定 PDF），並拖曳上傳 <strong>PDF</strong>（上限 15 MB，可分類為「簡報投影片」、「會議附件」或「會議議程 PDF」），統一由 SharePoint 管理。所有 PDF 皆須簽名解鎖、禁下載列印、含個人浮水印並於到期時自動收回。
                </p>
              </div>
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <FileText className="h-3.5 w-3.5 text-red-600" />
                    2026_季度簡報.pdf（18 頁）
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    開放閱讀中
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5">
                    <Clock className="h-3 w-3" /> 截止：16:30 自動收回
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-amber-800">
                    <Lock className="h-3 w-3" /> 畫布個人浮水印・禁下載
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2D: Meeting QR Code & Poster */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <QrCode className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  步驟 4：產生每場會議專屬 QR Code（投影／海報下載）
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  點擊上方「<strong>會議 QR Code</strong>」，可切換「<strong>手機自助簽到</strong>」或「<strong>公用平板模式</strong>」專屬條碼。點「<strong>全螢幕投影</strong>」可直接投上大螢幕，或點「<strong>下載海報 PNG</strong>」印出貼在會議室門口！
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex items-center gap-3">
                  <div className="grid h-12 w-12 shrink-0 grid-cols-3 gap-0.5 rounded-lg border-2 border-[#1e3a5f] p-1">
                    <span className="bg-[#1e3a5f]" />
                    <span className="bg-slate-200" />
                    <span className="bg-[#1e3a5f]" />
                    <span className="bg-slate-200" />
                    <span className="bg-[#1e3a5f]" />
                    <span className="bg-slate-200" />
                    <span className="bg-[#1e3a5f]" />
                    <span className="bg-slate-200" />
                    <span className="bg-[#1e3a5f]" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900">每場會議獨立鎖定 QR Code</p>
                    <p className="mt-0.5 text-[10px] text-slate-500">掃碼自動免輸通行碼・只顯示當場名單</p>
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <span className="rounded bg-[#1e3a5f] px-2 py-1 text-center text-[10px] font-semibold text-white">
                    全螢幕投影
                  </span>
                  <span className="rounded border border-slate-200 px-2 py-1 text-center text-[10px] font-medium text-slate-700">
                    下載海報 PNG
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 3: Mobile Self-Check-In (Attendees) */}
      {showSection(['attendee']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 font-mono text-sm font-bold text-white">
                03
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">與會同仁：手機掃碼自助簽到、查看餐飲與線上讀檔</h2>
                <p className="text-xs text-slate-500">對象：全體與會同仁（免裝 App，手機相機一掃即簽，30 秒完成）</p>
              </div>
            </div>
            <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
              手機專屬極簡介面
            </span>
          </div>

          {/* 4-Step Mobile Visual Storyboard */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Mobile Step 1 */}
            <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-bold text-white">
                  1
                </span>
                <h3 className="text-sm font-bold text-slate-900">掃碼開啟名單</h3>
              </div>
              <div className="mt-3 flex-1 rounded-xl border border-slate-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-400">
                  <Search className="h-3.5 w-3.5" />
                  <span>搜尋姓名、員工編號或單位…</span>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center justify-between rounded-lg border border-[#1e3a5f]/30 bg-[#1e3a5f]/5 px-2.5 py-1.5">
                    <div>
                      <p className="font-bold text-[#1e3a5f]">
                        陳怡君 <span className="font-mono text-[10px] font-normal text-slate-400">A01024</span>
                      </p>
                      <p className="text-[10px] text-slate-500">資訊發展局</p>
                    </div>
                    <span className="rounded-full bg-[#1e3a5f] px-2 py-0.5 text-[10px] font-semibold text-white">
                      簽到
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 px-2.5 py-1.5 text-slate-500">
                    <span>找不到自己？</span>
                    <span className="font-semibold text-slate-700">+ 現場補登</span>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600">
                用手機相機掃描門口海報或投影幕 QR Code，輸入<strong>姓名</strong>或<strong>員工編號</strong>快速點選自己；名單沒有時點「現場補登」。
              </p>
            </div>

            {/* Mobile Step 2 */}
            <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-bold text-white">
                  2
                </span>
                <h3 className="text-sm font-bold text-slate-900">手寫簽名／代理</h3>
              </div>
              <div className="mt-3 flex-1 rounded-xl border border-slate-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex items-center gap-1.5 rounded-md bg-indigo-50/80 px-2 py-1 text-[10px] font-medium text-indigo-800">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded border border-indigo-400 bg-white text-[9px]">
                    ✓
                  </span>
                  <span>可勾選：由他人代理出席（填代理人）</span>
                </div>
                <div className="mt-2 flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50">
                  <svg viewBox="0 0 180 60" className="h-12 w-36">
                    <path
                      d="M 22 36 Q 42 12 62 32 T 104 28 T 148 34"
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <div className="mt-2 rounded-lg bg-[#1e3a5f] py-1.5 text-center text-[10px] font-semibold text-white">
                  ✓ 確認送出簽名報到
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600">
                以手指順暢手寫簽名（可選墨色／粗細／復原）；若代主管出席，先勾選「<strong>由他人代理出席</strong>」填入代理人姓名再簽名。
              </p>
            </div>

            {/* Mobile Step 3 */}
            <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-bold text-white">
                  3
                </span>
                <h3 className="text-sm font-bold text-slate-900">簽到回執與餐飲</h3>
              </div>
              <div className="mt-3 flex-1 rounded-xl border border-emerald-200 bg-white p-3 text-[11px]" aria-hidden="true">
                <div className="flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="font-bold">簽到成功！</span>
                  <span className="ml-auto font-mono text-[10px] text-slate-400">13:52</span>
                </div>
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 p-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900">
                      <Utensils className="h-3 w-3 text-amber-700" />
                      餐飲領取資訊
                    </span>
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800">
                      素食
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-amber-950/90">會後於報到處領取餐盒與茶飲</p>
                </div>
                <div className="mt-2 rounded-lg bg-[#1e3a5f] py-1.5 text-center text-[10px] font-semibold text-white">
                  閱讀會議附件與投影片
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600">
                送出立刻看到綠色回執與報到時間；若會議有供餐，會同步顯示您的<strong>個人餐點</strong>與領取地點說明。
              </p>
            </div>

            {/* Mobile Step 4 */}
            <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-bold text-white">
                  4
                </span>
                <h3 className="text-sm font-bold text-slate-900">看議程與閱讀投影片</h3>
              </div>
              <div className="mt-3 flex-1 rounded-xl border border-slate-200 bg-slate-900 p-3 text-[11px] text-white" aria-hidden="true">
                <div className="flex items-center justify-between text-[10px] text-slate-300">
                  <span>季度簡報.pdf · 投影片</span>
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">僅供閱讀</span>
                </div>
                <div className="relative mt-2 flex h-24 items-center justify-center overflow-hidden rounded-lg bg-white p-2 text-slate-800">
                  <div className="space-y-1 text-center">
                    <div className="mx-auto h-2 w-24 rounded bg-slate-300" />
                    <div className="mx-auto h-1.5 w-28 rounded bg-slate-200" />
                    <div className="mx-auto h-1.5 w-20 rounded bg-slate-200" />
                  </div>
                  <span className="pointer-events-none absolute -rotate-12 text-[10px] font-bold tracking-wider text-slate-400/50">
                    僅供會議閱讀 · 陳怡君
                  </span>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600">
                「<strong>會議議程</strong>」免簽名可先看；完成簽到後於「<strong>附件投影片</strong>」或主頁「<strong>今日議程與附件</strong>」即可線上滑動閱讀（投影片整頁適應、帶個人浮水印、無下載列印）。
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 4: Public Tablet Kiosk & Offline Sync */}
      {showSection(['staff']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-600 font-mono text-sm font-bold text-white">
                04
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">報到處公用平板模式（Kiosk）與「斷網離線暫存補傳」</h2>
                <p className="text-xs text-slate-500">對象：會議室入口報到台工作人員（iPad / Android 平板推薦橫向擺放）</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              斷網不斷線・連網自動補傳
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Tablet Visual Mockup */}
            <div className="lg:col-span-6" aria-hidden="true">
              <div className="rounded-2xl border-2 border-slate-800 bg-slate-900 p-2.5 shadow-sm">
                <div className="overflow-hidden rounded-xl bg-slate-50">
                  {/* Mock Kiosk Header */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-3 py-2 text-[10px]">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-[#1e3a5f]/10 px-1.5 py-0.5 font-bold text-[#1e3a5f]">
                        公用平板模式
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                        <WifiOff className="h-2.5 w-2.5" /> 目前離線 · 自動暫存
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-900">
                        <CloudUpload className="h-2.5 w-2.5" /> 待補傳 3 筆
                      </span>
                      <span className="rounded border border-slate-200 px-1.5 py-0.5 text-slate-600">
                        📱 掃碼分流
                      </span>
                      <span className="rounded border border-slate-200 px-1.5 py-0.5 text-slate-500">
                        🔒 退出
                      </span>
                    </div>
                  </div>
                  {/* Mock Kiosk Split */}
                  <div className="grid grid-cols-12 gap-2.5 p-3 text-[10px]">
                    <div className="col-span-5 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2">
                      <div className="rounded bg-slate-100 px-2 py-1 text-slate-400">搜尋姓名／員編…</div>
                      <div className="rounded bg-[#1e3a5f]/10 px-2 py-1.5 font-bold text-[#1e3a5f]">
                        黃冠宇 · A01210
                      </div>
                      <div className="rounded px-2 py-1 text-slate-500">吳佩珊 · A01316</div>
                      <div className="rounded px-2 py-1 text-emerald-700">✓ 陳怡君（已報到）</div>
                    </div>
                    <div className="col-span-7 flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-3 text-center">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                        <Check className="h-4 w-4" />
                      </div>
                      <p className="mt-1.5 text-xs font-bold text-slate-900">陳怡君 已完成簽到！</p>
                      <p className="mt-1 rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-medium text-amber-800">
                        已暫存於本機，恢復連線自動補傳
                      </p>
                      <p className="mt-1 text-[9px] text-slate-400">3 秒後自動清空迎接下一位…</p>
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-center text-[11px] text-slate-500">
                示意圖：公用平板全螢幕介面與斷網暫存補傳狀態列
              </p>
            </div>

            {/* Key Operational Points */}
            <div className="space-y-3 text-xs leading-relaxed text-slate-600 lg:col-span-6">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Tablet className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  1. 一鍵進入全螢幕報到台，3 秒換下一位
                </p>
                <p className="mt-1">
                  在上方會議列按「<strong>公用平板模式</strong>」（或掃平板專屬 QR Code）即鎖定當場會議並隱藏所有管理與刪除按鈕。貴賓簽完後畫面顯示 3 秒完成提示並自動歸零，直接接下一位。
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <QrCode className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  2. 現場排隊太多？點右上角直接開手機掃碼分流
                </p>
                <p className="mt-1">
                  平板頁首常駐「<strong>手機掃碼 QR Code</strong>」按鈕，尖峰時段點開即可讓後方排隊同仁直接掃平板螢幕改用自己手機簽到。
                </p>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-amber-950">
                  <CloudUpload className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  3. Wi-Fi 斷線自動暫存，恢復連線自動補傳
                </p>
                <p className="mt-1 text-amber-950/90">
                  斷網時簽名與現場補登會安全寫入本機 IndexedDB（連誤按重新整理都不掉單），頁首即時顯示「<strong>待補傳 N 筆</strong>」。只要連回網路就會自動依序補傳至 SharePoint，亦可手動點擊按鈕立即補傳。
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Lock className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                  4. 退出公用模式具公司通行碼安全鎖
                </p>
                <p className="mt-1">
                  雲端模式下點「<strong>退出公用模式</strong>」會跳出密碼驗證框，須由工作人員輸入公司通行碼方可返回管理介面（若尚有待補傳紀錄亦會主動提醒）。
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 5: Staff Check-In Desk */}
      {showSection(['staff']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 font-mono text-sm font-bold text-white">
                05
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">工作人員報到櫃檯：即時統計、請假／未到與文件現場控管</h2>
                <p className="text-xs text-slate-500">對象：現場報到櫃檯工作人員（管理模式「現場簽到」分頁）</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('checkin')}
              className="no-print inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-slate-50"
            >
              前往現場簽到
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Users className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                5 欄即時出席儀表板
              </div>
              <div className="mt-3 grid grid-cols-5 gap-1 rounded-lg border border-slate-200 bg-white p-2 text-center font-mono text-[10px]" aria-hidden="true">
                <div>
                  <p className="text-slate-400">應到</p>
                  <p className="font-bold text-slate-900">24</p>
                </div>
                <div>
                  <p className="text-slate-400">實到</p>
                  <p className="font-bold text-emerald-700">19</p>
                </div>
                <div>
                  <p className="text-slate-400">請假</p>
                  <p className="font-bold text-blue-700">2</p>
                </div>
                <div>
                  <p className="text-slate-400">未到</p>
                  <p className="font-bold text-amber-700">3</p>
                </div>
                <div>
                  <p className="text-slate-400">出席率</p>
                  <p className="font-bold text-[#1e3a5f]">79%</p>
                </div>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                即時掌握應到、實到（附註含代理人數）、請假、未到與出席率，多台手機與平板簽到結果會自動彙總顯示。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserCheck className="h-4 w-4 text-blue-700" aria-hidden="true" />
                請假／未到登記與餐飲核對
              </div>
              <div className="mt-3 flex flex-wrap gap-1 text-[10px]" aria-hidden="true">
                <span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-700">公假</span>
                <span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-700">公差</span>
                <span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-700">事假</span>
                <span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-700">派員代理</span>
                <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-800">🍱 素食核對</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                可快速標記請假／未到並填寫事由；點選已簽名人員若要改狀態會跳確認視窗防誤刪。簽完右側同步顯示該員餐點提醒，方便發放餐券。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                會議文件現場延長或關閉
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2 text-[10px]" aria-hidden="true">
                <span className="rounded border border-slate-200 px-2 py-1 font-medium text-slate-700">
                  延長 30 分鐘
                </span>
                <span className="rounded border border-red-200 px-2 py-1 font-medium text-red-700">
                  立即關閉文件存取
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                會議延長時可一鍵「<strong>延長 30 分鐘</strong>」；若會議提前散會，點「<strong>立即關閉文件存取</strong>」，所有手機端閱讀畫面將立刻鎖定清除。
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 6: Post-Meeting Export & Admin Dashboard */}
      {showSection(['organizer']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 font-mono text-sm font-bold text-white">
                06
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">會後歸檔與後臺管理：PDF 簽到冊、Excel 統計與封存</h2>
                <p className="text-xs text-slate-500">對象：會議承辦人、單位主管（一鍵完成公文歸檔與年度統計）</p>
              </div>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('export')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-slate-50"
              >
                報表預覽與匯出
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                後臺管理
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Download className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                正式 A4 PDF 簽到冊
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                點擊右上角「<strong>匯出 PDF 簽到冊</strong>」或至「報表預覽與匯出」切換全部名冊／僅已報到。自動排版成 241 DPI 多頁 A4 正式公文樣式，完整嵌入每位與會者的手寫簽名、員工編號、代理標註、請假事由與頁碼。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                雙工作表 Excel 歸檔清單
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                匯出 `.xlsx` 檔案包含「<strong>報到名冊</strong>（含員工編號、餐點、代理與時間）」與「<strong>會議與出席摘要</strong>（含各單位出席率與各餐點名單總計／已報到實領份數）」，並內建公式注入資安防護。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Archive className="h-4 w-4 text-slate-700" aria-hidden="true" />
                後臺管理封存與年度總表
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                已結束的會議可在「<strong>後臺管理</strong>」點選「<strong>封存</strong>」，讓日常下拉選單保持清爽、歷史紀錄永久留存；並可依期間篩選後一鍵匯出「全系統會議紀錄總表 Excel」。
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Multi-Department Sharing & Onboarding Guide (Super Admin only) */}
      {isSuperAdmin && showSection(['organizer']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] text-white">
                <Building2 className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  跨單位分享與開通新單位指南（多單位資料隔離）
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  免改程式、免重建系統！總管理員只需在 SharePoint 新增一筆資料，即可開通新單位並確保各單位簽到資料互不干擾
                </p>
              </div>
            </div>
            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-900">
              總管理員專用操作
            </span>
          </div>

          {/* 3-Step Onboarding Cards */}
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                1
              </span>
              <h3 className="mt-2.5 text-sm font-bold text-slate-900">
                開啟 SharePoint「Departments」清單
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                前往承辦單位的 SharePoint 網站內容，打開名為{' '}
                <code className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-800">
                  Departments
                </code>{' '}
                的清單，點擊左上角「<strong>＋ 新增</strong>」。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                2
              </span>
              <h3 className="mt-2.5 text-sm font-bold text-slate-900">
                填寫 4 個欄位即可開通
              </h3>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-slate-600">
                <li>
                  • <strong>標題（Title）</strong>：單位名稱（如 <code className="font-mono">人資室</code>）
                </li>
                <li>
                  • <strong>Passcode</strong>：自訂該單位專屬通行碼
                </li>
                <li>
                  • <strong>Role</strong>：填{' '}
                  <code className="rounded bg-slate-200/80 px-1 font-mono text-[11px]">department</code>
                </li>
                <li>
                  • <strong>IsActive</strong>：填{' '}
                  <code className="rounded bg-slate-200/80 px-1 font-mono text-[11px]">true</code>（停用改{' '}
                  <code className="font-mono">false</code>）
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                3
              </span>
              <h3 className="mt-2.5 text-sm font-bold text-slate-900">
                交付系統網址與單位通行碼
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                將本系統網址與該單位專屬通行碼提供給對方承辦人。對方登入後，雲端後端<strong>只會載入該單位的會議、名單與文件</strong>，完全看不到也改不到其他單位資料。
              </p>
            </div>
          </div>

          {/* Role & Security Highlights */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[#1e3a5f]/20 bg-[#1e3a5f]/[0.03] p-4 text-xs leading-relaxed text-slate-700">
              <div className="flex items-center gap-1.5 font-bold text-[#1e3a5f]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                一般單位與現場防誤觸保護
              </div>
              <p className="mt-1.5">
                一般單位登入後僅存取所屬單位紀錄；在現場未解鎖「管理模式」前，系統會自動<strong>鎖定顯示目前單場會議並隱藏切換下拉選單</strong>，避免現場人員或路過同仁誤切查看其他會議名單。
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                總管理員權限與 QR Code 安全提醒
              </div>
              <p className="mt-1.5 text-amber-900">
                總管理員可跨單位篩選、管理所有會議並指定會議所屬單位。為防總管理員密碼外流，以總管理員身分開啟「會議 QR Code」時<strong>不會自動嵌入通行碼</strong>；要讓同仁掃碼免輸密碼，請改用該單位通行碼登入後再產生 QR Code。
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Install as iOS / iPadOS / Android Home Screen App (PWA) */}
      {showSection(['organizer', 'staff', 'attendee']) && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <img
                src="./icons/icon-192.png"
                alt="玄墨議錄 App 圖示"
                className="h-11 w-11 shrink-0 rounded-2xl border border-slate-200 shadow-xs"
              />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  將「玄墨議錄」加入主畫面（存成手機／iPad 桌面 App）
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  免去 App Store 下載！存到桌面後即享全螢幕無網址列體驗，且支援斷網從桌面直接啟動
                </p>
              </div>
            </div>

            {isInstalledStandalone ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                目前已以桌面 App 模式開啟
              </span>
            ) : installPrompt ? (
              <button
                type="button"
                onClick={() => void handleInstallApp()}
                className="no-print inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                一鍵安裝玄墨議錄 App
              </button>
            ) : null}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* iPhone / iPad Safari Guide */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Smartphone className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
                iPhone / iPad（使用 Safari 瀏覽器）
              </p>
              <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-[10px] font-bold text-white">
                    1
                  </span>
                  <span>
                    以 <strong>Safari</strong> 開啟玄墨議錄網址，點擊工具列的「
                    <Share className="mx-0.5 inline h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                    <strong>分享</strong>」圖示。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-[10px] font-bold text-white">
                    2
                  </span>
                  <span>
                    向上滑動選單，點選「
                    <PlusSquare className="mx-0.5 inline h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                    <strong>加入主畫面</strong>」。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-[10px] font-bold text-white">
                    3
                  </span>
                  <span>
                    確認名稱為「<strong>玄墨議錄</strong>」並開啟「<strong>打開為網頁 App</strong>」開關後按右上角「<strong>新增</strong>」，桌面即出現專屬全螢幕 App 圖示！
                  </span>
                </li>
              </ol>
            </div>

            {/* Android / Windows Guide */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Tablet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Android 平板／手機 & Windows（Chrome / Edge）
              </p>
              <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-700 font-mono text-[10px] font-bold text-white">
                    1
                  </span>
                  <span>
                    以 <strong>Chrome</strong> 或 <strong>Edge</strong> 開啟玄墨議錄網址。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-700 font-mono text-[10px] font-bold text-white">
                    2
                  </span>
                  <span>
                    點選瀏覽器右上角選單（⋮）→「<strong>安裝應用程式</strong>」或「<strong>加到主畫面</strong>」（若上方出現藍色安裝按鈕亦可直接一鍵安裝）。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-700 font-mono text-[10px] font-bold text-white">
                    3
                  </span>
                  <span>
                    報到處公用平板加入桌面後，點開即為全螢幕獨立 App，且搭配離線快取就算會場 Wi-Fi 斷線也能順利啟動！
                  </span>
                </li>
              </ol>
            </div>
          </div>
        </section>
      )}

      {/* FAQ Accordion Section (Native <details>/<summary>) */}
      {showSection(['faq', 'organizer', 'staff', 'attendee']) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
                <HelpCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">常見問題與現場排除（FAQ）</h2>
                <p className="text-xs text-slate-500">點擊問題展開詳細解答，現場遇到狀況可快速查詢</p>
              </div>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              共 {FAQ_LIST.length} 題
            </span>
          </div>

          <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
            {FAQ_LIST.map((item, idx) => (
              <details
                key={item.q}
                open={roleFilter === 'faq' && idx < 3}
                className="group bg-white first:rounded-t-xl last:rounded-b-xl"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {item.tag}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{item.q}</span>
                  </div>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3.5 text-xs leading-relaxed text-slate-700">
                  {item.a}
                </div>
              </details>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
              <span>
                需要系統管理員查看 SharePoint 清單欄位或 Power Automate 建置指引？請解鎖管理模式後，前往「<strong>後臺管理 → 雲端連線設定</strong>」查看 4 分頁建置指南。
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin', 'cloud')}
              className="no-print inline-flex items-center gap-1 font-semibold text-[#1e3a5f] hover:underline whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              前往後臺雲端設定
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
