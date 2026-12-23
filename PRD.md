# 產品需求規格書（PRD）— 玄墨議錄（會議手寫簽到系統）

> **文件版本**：v2.14（多單位通行碼分艙隔離、總管理員權限、精簡模式單場會議鎖定與防 Power Automate 限速保護）  
> **最後更新日期**：2026-12-23  
> **產品名稱**：玄墨議錄 — 會議手寫簽到系統（Meeting Attendance Sheet）  
> **專案代號**：`meeting-attendance-sheet`

---

## 1. 產品願景與背景

### 1.1 產品定位
**玄墨議錄**是一套專為企業、政府機關與組織會議打造的**數位手寫簽到與報到歸檔 Web 系統**。系統採用純前端靜態網頁架構（可部署於 GitHub Pages 或內部靜態空間），結合 **Microsoft SharePoint Lists ＋ Power Automate** 實現零自建後端、免 IT Entra ID 應用程式註冊的多裝置即時雲端同步。

### 1.2 核心痛點與解決方案
| 傳統紙本／表單簽到痛點 | 玄墨議錄解決方案 |
| --- | --- |
| 紙本簽到表容易排隊擁擠、難以即時統計出席率 | 提供**手機掃碼自助簽到（每會議專屬 QR Code）**、**公用平板簽到模式（Kiosk）**與**工作人員報到櫃檯**三軌並行，即時更新應到／實到／請假／未到與出席率。 |
| 數位表單（Google Forms / Microsoft Forms）缺乏正式「手寫簽名」法律／公文歸檔憑證 | 內建高 DPI 速度感應手寫簽名板，支援滑鼠、觸控螢幕與手寫筆，並自動將手寫簽名嵌入 **A4 正式 PDF 簽到冊**。 |
| 多台報到裝置資料不同步、手動貼長網址設定繁瑣 | 讀取／寫入流程 URL 內建為預設常數（支援 `.env` / GitHub Secrets），使用者僅於初始化時輸入一次「**公司通行碼**」即可自動連線並多機輪詢同步。 |
| 會後統計各單位出席狀況與整理簽到名冊耗時 | 一鍵匯出 **241 DPI 含手寫簽名多頁 PDF 簽到冊**與**雙工作表 Excel 歸檔清單**（含總體與各單位出席率統計）。 |

---

## 2. 目標使用者與角色權限

| 角色 | 使用場景與裝置 | 使用之檢視模式 | 核心權限與任務 |
| --- | --- | --- | --- |
| **會議主辦／承辦人員** | 會前於電腦準備會議資訊、匯入名單、會後匯出 PDF / Excel 歸檔 | `admin`（完整管理介面） | 建立／編輯／刪除會議、Excel/CSV/貼上匯入名單、產生與投影會議 QR Code、下載海報、匯出 PDF 與 Excel、管理雲端連線。 |
| **現場報到櫃檯工作人員** | 會議現場協助貴賓報到、登記請假／未到與備註 | `admin`（現場簽到分頁） | 搜尋點名、協助手寫簽名、標記請假／未到與事由、現場補登、取消／重設報到狀態。 |
| **與會人員（手機自簽）** | 以個人手機掃描投影螢幕或門口海報上的會議 QR Code | `self_checkin`（手機自助簽到） | **鎖定單一會議**；搜尋或點選自己姓名、手寫簽名送出報到、查看簽到成功回執、現場補登自己資料，並於**完成簽到後在有效期限內線上閱讀會議 PDF 文件（不可下載、含個人浮水印）**。**無法**切換會議、管理名單、標記他人缺席或匯出報表。 |
| **與會人員（公用平板）** | 於會議室入口公用平板（iPad / Android 平板）輪流手寫簽到 | `tablet_kiosk`（公用平板模式） | **鎖定單一會議**；大按鈕搜尋姓名、大面積手寫簽名、完成後自動歸零供下一位簽到、可喚出 QR Code 讓排隊人員改用手機掃碼分流。需二次確認方可退出回管理模式。 |
| **系統管理員／建置者（總管理員）** | 一次性建置公司 SharePoint 清單、Power Automate 流程，並管理跨單位通行碼與全系統會議 | `admin`（`super_admin` 角色） | 以總管理員通行碼登入（或於「進入管理模式」視窗直接輸入總管理員通行碼即時切換身分）後可讀取、篩選、編輯與刪除**所有單位**之會議，於「會議與名單設定」指定會議歸屬單位，並僅於總管理員身分下於「使用手冊」顯示跨單位開通新單位操作指南；於 SharePoint `Departments` 清單新增一列即可開通新單位。產生 QR Code 時系統自動阻擋嵌入總管理員通行碼以防外洩。 |
| **一般單位承辦人** | 各受邀使用單位之承辦人與現場工作人員 | `admin`（`department` 角色） | 以該單位專屬通行碼登入後，雲端後端僅回傳並允許寫入**該單位所屬之會議、名單與文件**，完全無法檢視或異動其他單位資料；於同瀏覽器切換至尚無會議的新單位時，系統亦會自動清空前單位之畫面狀態與離線快取，避免跨單位殘留。未解鎖「管理模式」前，現場精簡模式鎖定顯示目前單場會議並隱藏切換下拉選單。 |

---

## 3. 系統架構與技術堆疊

### 3.1 技術堆疊
| 層級 | 技術選型 | 版本／用途說明 |
| --- | --- | --- |
| 前端框架 | **React 19** + **TypeScript** | 單頁應用程式（SPA），嚴格型別定義 |
| 建置工具 | **Vite 8** (`@vitejs/plugin-react`) | 快速開發伺服器與靜態打包（支援 GitHub Actions 相對路徑 `./`） |
| 樣式系統 | **Tailwind CSS v4** (`@tailwindcss/vite`) | 商務公文風 Slate + Navy (`#1e3a5f`) 設計系統與 `@media print` 列印樣式 |
| 圖示庫 | **Lucide React** (`^0.546.0`) | 一致性線條風格介面圖示 |
| QR Code 生成 | **qrcode** (`qrcode` + `@types/qrcode`) | 100% 前端離線生成高解析度 QR Code Data URL 與海報 Canvas 合成 |
| Excel 處理 | **ExcelJS (`exceljs`)** + RFC 4180 CSV 解析器 | 安全讀取 `.xlsx` / `.csv`（單檔上限 10 MB）、下載匯入範本、匯出防公式注入之雙工作表歸檔 `.xlsx` |
| PDF 產製 | **jsPDF (`^4.2.1`)** + HTML5 Canvas | 以 241 DPI（`9.5 px/mm`）離屏 Canvas 繪製完美支援繁體中文與手寫簽名的多頁 A4 PDF |
| PDF 防下載線上閱讀 | **PDF.js (`pdfjs-dist`)** + HTML5 Canvas | 離線 Worker 逐頁純畫布渲染 PDF、內嵌半透明個人浮水印、無原生下載／列印工具列 |
| 雲端資料庫 | **Microsoft SharePoint Lists** | `Meetings`（會議主檔）與 `Attendees`（人員與簽到紀錄）兩張清單 |
| API 閘道 | **Microsoft Power Automate** | 兩條 HTTP Trigger 流程（Read Flow / Write Flow）負責 `passcode` 驗證與 SharePoint CRUD |
| 部署託管 | **GitHub Pages**（GitHub Actions） | 推送至 `main` 自動注入 Secrets 建置並部署 |

### 3.2 系統整體架構圖

```mermaid
flowchart LR
  subgraph Clients["多端使用裝置（純靜態 SPA）"]
    Admin["管理／櫃檯裝置\n(admin 模式)"]
    Kiosk["報到處公用平板\n(tablet_kiosk 模式)"]
    Phone["與會者個人手機\n(self_checkin 模式)"]
  end

  subgraph Hosting["靜態託管"]
    GHPages["GitHub Pages / 本機 Vite\n(預先注入 DEFAULT_*_FLOW_URL)"]
  end

  subgraph M365["公司 Microsoft 365 環境"]
    ReadFlow["Power Automate\nRead Flow (HTTP POST)"]
    WriteFlow["Power Automate\nWrite Flow (HTTP POST)"]
    SPMeetings[("SharePoint 清單\nMeetings")]
    SPAttendees[("SharePoint 清單\nAttendees")]
  end

  GHPages -.載入前端程式.-> Clients
  Admin -- "POST { passcode }" --> ReadFlow
  Kiosk -- "POST { passcode }" --> ReadFlow
  Phone -- "POST { passcode }" --> ReadFlow

  Admin -- "POST { passcode, action, ... }" --> WriteFlow
  Kiosk -- "POST { passcode, action: upsert_attendee }" --> WriteFlow
  Phone -- "POST { passcode, action: upsert_attendee }" --> WriteFlow

  ReadFlow --> SPMeetings
  ReadFlow --> SPAttendees
  WriteFlow --> SPMeetings
  WriteFlow --> SPAttendees
```

### 3.3 專案檔案與模組職責

| 檔案路徑 | 職責說明 |
| --- | --- |
| `src/App.tsx` | 應用程式核心狀態容器、URL Hash 與 `sessionStorage` 啟動模式判定、多會議 CRUD、防抖／輪詢雲端同步、三種檢視模式切換、`CloudAuthError` 統一處理與 Toast 通知。 |
| `src/types/meeting.ts` | 全域型別定義（`MeetingInfo`, `Attendee`, `MeetingRecord`, `CloudSyncConfig`, `AttendanceStats`, `UnitAttendanceStat`, `WorkspaceTab`, `AppViewMode`, `CheckInFilter`, `PenSettings`）與 `getAttendeeStatus()`。 |
| `src/utils/cloudSync.ts` | 預設讀寫 URL 常數（`DEFAULT_READ_FLOW_URL` / `DEFAULT_WRITE_FLOW_URL`）、`CloudAuthError`、`CloudNetworkError`、`isRetryableCloudError`、逾時保護 `fetchWithTimeout`（讀取 25 秒、寫入 15 秒、文件 30 秒）、SharePoint 讀寫 API 封裝、欄位正規化與 `#connect=` / `#checkin=` / `#kiosk=` 編解碼工具。 |
| `src/utils/offlineQueue.ts` | 本機 `IndexedDB`（`huiqiantong_offline_db`）離線暫存佇列與最新雲端會議名單快取引擎（`pending_attendees` 以 `meetingCode::attendeeId` 自動去重、`cloud_snapshot` 斷網重整快取、`overlayPendingQueueOnMeetings` 防覆蓋疊加器）。 |
| `src/utils/excelUtils.ts` | 以 `ExcelJS` 與 RFC 4180 解析 `.xlsx` / `.csv`（10 MB 上限與禁用舊版 `.xls`）、批次文字貼上解析、匯入範本下載、匯出防公式注入（`sanitizeExcelCell`）之雙工作表歸檔 `.xlsx` 與全系統總表。 |
| `src/utils/pdfUtils.ts` | 241 DPI 離屏 Canvas A4 排版引擎，負責封面表頭、續頁表頭、手寫簽名影像等比嵌入、頁碼頁尾與 `jsPDF` 打包下載。 |
| `src/data/sampleData.ts` | 預設示範會議資訊、12 位與會者名單與 3 組程式繪製示範手寫簽名，供初次本機模式體驗。 |
| `src/utils/docStorage.ts` | 本機 `IndexedDB`（`huiqiantong_docs_db`）PDF 二進位檔案暫存、Base64 轉換、檔案大小格式化、預設截止時間推算與存取權限即時判定工具。 |
| `src/components/SecurePdfViewer.tsx` | 純 Canvas 防下載 PDF 線上閱讀器（`pdfjs-dist` 渲染、畫布直繪防外流浮水印、禁用右鍵／選取／列印／`Ctrl+S`/`Ctrl+P`、每秒到期檢查並自動清空畫布）。 |
| `src/components/PasscodeInitModal.tsx` | 初始化公司通行碼驗證彈窗（支援密碼顯隱、缺少預設網址警示、暫以本機模式使用與跳轉後臺進階設定）。 |
| `src/components/AdminUnlockModal.tsx` | 管理模式解鎖對話框（優先驗證 `VITE_ADMIN_PASSCODE`，未設定時自動沿用公司通行碼，解鎖狀態僅存於當次分頁 `sessionStorage`）。 |
| `src/components/MeetingSwitcherBar.tsx` | 頂部會議切換列（切換會議、新建會議、刪除會議、開啟會議 QR Code、切換公用平板模式、雲端同步狀態與快速連線按鈕）。 |
| `src/components/CheckInView.tsx` | 管理／櫃檯端現場簽到工作區（5 欄 KPI 統計、左側名單篩選搜尋與補登、右側手寫簽名與請假／未到狀態切換）。 |
| `src/components/SignaturePad.tsx` | 可重用高 DPI 手寫簽名元件（Pointer Events、筆畫速度感應、墨色／筆觸控制、復原／清除、自動裁切與 `<20KB` PNG 匯出）。 |
| `src/components/MeetingQrModal.tsx` | 會議專屬 QR Code 彈窗（手機自助簽到 vs 公用平板切換、全螢幕投影、960×1240 海報 PNG 下載、複製連結、新分頁預覽、通行碼嵌入開關與本機網域覆寫）。 |
| `src/components/SelfCheckInView.tsx` | 手機掃碼自助簽到專屬視圖（鎖定單場會議、三步驟搜尋→簽名→成功回執、現場補登、已報到防誤覆寫確認）。 |
| `src/components/TabletKioskView.tsx` | 公用平板專用全螢幕簽到介面（隱藏管理功能、雙欄觸控最佳化、完成自動歸零迎接下一位、內嵌手機掃碼 QR Code 分流、退出確認）。 |
| `src/components/SetupView.tsx` | 會議基本資訊表單、Excel/CSV 拖曳匯入、批次貼上、單筆新增／行內編輯／刪除、清除全部簽名與還原示範資料。 |
| `src/components/ReportExportView.tsx` | 全部名冊／僅已報到範圍切換、各單位出席率統計表、正式 A4 紙本樣式即時預覽、直接列印與 PDF / Excel 下載。 |
| `src/components/AdminDashboardView.tsx` | 後臺管理總覽介面（全系統 5 欄 KPI、歷史會議搜尋／狀態與期間篩選／排序、封存與還原、單場快速 PDF/Excel 匯出與全系統會議總表 Excel 匯出）。 |
| `src/components/CloudSyncView.tsx` | 精簡雲端同步設定表單（通行碼＋同步頻率）、可收合進階 URL 檢視／覆寫區、平板快速連線網址複製，以及 4 分頁互動式公司環境建置指南。 |
| `src/components/UserGuideView.tsx` | 圖文並茂網頁版使用者說明手冊（角色篩選、全景流程 SVG 圖解、6 大章節擬真 UI 示意卡、10 題手風琴 FAQ 與列印／另存 PDF 手冊）。 |
| `src/components/QuickHelpModal.tsx` | 手機自助與公用平板模式專用精簡 3 步驟操作導引彈窗（以原生 `<dialog>` 實作，不跳離簽到流程）。 |
| `src/components/CloneMeetingModal.tsx` | 例行會議一鍵複製對話框（自訂新會議名稱／日期／時間、可選是否帶入上次現場補登人員、自動清空舊簽名與狀態）。 |
| `src/utils/attendanceStats.ts` | 零相依出席統計純函式（`computeAttendanceStats`、`computeUnitStats`），獨立拆分避免首屏載入 `xlsx` 套件。 |
| `src/components/NativeDialog.tsx` | 通用原生 `<dialog>` 彈窗封裝（`showModal()` Top-layer、防背景捲動穿透、跨瀏覽器輕觸外部關閉降級）。 |
| `src/components/MeetingMaterialsPanel.tsx` | 議程時間軸（`AgendaTimelinePanel`）與依分類分組、簽名解鎖閘門之附件清單（`DocumentsGatePanel`）共用元件，含已驗證讀者 `sessionStorage` 工具與浮水印文字產生。 |
| `src/components/TodayMaterialsView.tsx` | 公開「今日議程與附件」分頁（自動帶入今日會議、多場切換、議程免簽名、PDF 簽名後解鎖）。 |
| `src/components/InfoTip.tsx` | 輕量懸停／聚焦說明元件（滑鼠移入、鍵盤聚焦或觸控點擊時才浮現說明氣泡，保持各頁面介面極簡俐落）。 |
| `src/components/ConfirmDialog.tsx` | 通用無障礙確認對話框（支援 ESC 關閉、危險操作預設聚焦取消鈕與紅色樣式）。 |

---

## 4. 啟動初始化與三大檢視模式流程

### 4.1 系統啟動與路由判定邏輯（`loadInitialLaunchState`）

```mermaid
flowchart TD
  Start["開啟網頁"] --> CheckHash{"檢查 URL Hash"}
  CheckHash -- "#checkin=..." --> ParseShare1["解析 meetingId + 可選 passcode/URL\n清除網址列 Hash\n寫入 sessionStorage(self_checkin)"]
  CheckHash -- "#kiosk=..." --> ParseShare2["解析 meetingId + 可選 passcode/URL\n清除網址列 Hash\n寫入 sessionStorage(tablet_kiosk)"]
  CheckHash -- "#connect=..." --> ParseConn["解析 passcode/輪詢間隔/可選 URL\n儲存至 localStorage\n清除網址列 Hash → admin 模式"]
  CheckHash -- "無 Hash" --> CheckSession{"檢查 sessionStorage\n有無已鎖定模式?"}
  CheckSession -- "有 self_checkin / tablet_kiosk" --> RestoreMode["還原該檢視模式與鎖定 meetingId"]
  CheckSession -- "無" --> AdminMode["進入 admin 模式"]

  ParseShare1 --> CheckAuth
  ParseShare2 --> CheckAuth
  ParseConn --> CheckAuth
  RestoreMode --> CheckAuth
  AdminMode --> CheckAuth

  CheckAuth{"檢查雲端連線條件:\nenabled && passcode 非空\n&& 有效讀寫 URL 存在?"}
  CheckAuth -- "是" --> AutoPull["背景自動呼叫 Read Flow\n同步最新會議與名單"]
  CheckAuth -- "否" --> ShowModal["自動彈出 PasscodeInitModal\n要求輸入「公司通行碼」"]
  AutoPull -- "HTTP 401/403 (CloudAuthError)" --> PauseAndPrompt["自動停用輪詢\n彈出 PasscodeInitModal 顯示錯誤訊息"]
  AutoPull -- "HTTP 200" --> Ready["套用遠端資料並啟動定時輪詢"]
```

### 4.2 四大操作模式比較（簽到模式 vs 管理模式 vs 手機自簽 vs 公用平板）

| 維度 | 公開簽到模式（預設） | 管理模式（通行碼解鎖） | 手機掃碼自助模式（`self_checkin`） | 公用平板模式（`tablet_kiosk`） |
| --- | --- | --- | --- | --- |
| 進入方式 | 直接開啟主網址（預設） | 點右上角「🔒 管理模式」驗證通行碼（`VITE_ADMIN_PASSCODE` 或公司通行碼） | 掃描會議手機 QR Code（`#checkin=`） | 點擊「公用平板模式」或掃描平板 QR Code（`#kiosk=`） |
| 會議範圍 | 切換啟用中之會議（不可新建／複製／刪除） | 完整管理所有會議（含封存與歷史紀錄） | 鎖定單一場次（`lockedMeetingId`） | 鎖定單一場次（`lockedMeetingId`） |
| 版面配置 | 左上角復古雙框「墨」字方印 ＋ 極簡導覽列（`現場簽到`、`今日議程與附件`、`使用手冊`、`🔒 管理模式`）＋ 5 欄 KPI 與櫃檯簽到 | 完整 6 分頁（`現場簽到`、`今日議程與附件`、`會議與名單設定`、`報表預覽與匯出`、`後臺管理（含雲端連線設定）`、`使用手冊`）＋ `匯出 PDF` ＋ `返回簽到模式` | 單欄手機卡片（`max-w-lg`），步驟式引導 | 全螢幕簡化頁首 ＋ 左名單右簽名雙欄觸控版面 |
| 名單狀態操作 | 簽名報到、代理出席、請假、未到、現場補登（隱藏文件開關與名單設定） | 全部報到、管理設定、文件存取控管、匯出與雲端連線設定 | 僅限簽名報到、代理出席、檢視已報到簽名、現場補登 | 僅限簽名報到、代理出席、檢視已報到簽名、現場補登 |
| 重新整理保持模式 | 保持公開簽到模式 | `sessionStorage`（`huiqiantong_admin_unlocked_v1`），關閉分頁自動重新鎖定 | `sessionStorage` 保持 `self_checkin` | `sessionStorage` 保持 `tablet_kiosk`，退出須驗證管理通行碼 |

---

## 5. 詳細功能需求規格（Functional Requirements）

### FR-01：多會議生命週期管理
1. **會議切換**：於 `MeetingSwitcherBar` 下拉選單列出所有會議，格式為 `[YYYY-MM-DD] 會議名稱（N 人）`。
2. **新建會議**：
   - 產生唯一編號 `mtg-<timestamp>-<random5>`，預設名稱為 `新會議 (YYYY-MM-DD)`、日期為當日、時間為 `14:00 - 16:00`，名單為空。
   - 建立後自動切換至該會議並導向「會議與名單設定」分頁；雲端模式下立即呼叫 `upsert_meeting` 寫回並回存 SharePoint `spItemId`。
3. **刪除會議**：
   - 當會議數 `> 1` 時顯示刪除按鈕，點擊彈出二次確認視窗（顯示會議名稱與底下人員筆數）。
   - 刪除後自動切換至剩餘第一場會議；雲端模式下呼叫 `delete_meeting` 一併刪除會議與所屬人員。
4. **編輯會議中繼資料**：
   - 支援 8 個欄位：`title`（會議名稱）、`date`（日期，date input）、`time`（時間）、`location`（地點）、`host`（主持人）、`organizer`（主辦單位）、`notes`（備註）、`cateringInfo`（選填：餐飲資訊，與會者簽到完成後顯示）。
   - 雲端模式下採 **700ms 防抖（Debounce）** 自動呼叫 `upsert_meeting`，避免連續打字造成過多 API 請求；並對未建置 `CateringInfo` 欄之現有 SharePoint 清單提供零改欄相容同步。
5. **一鍵複製例行會議（`CloneMeetingModal`）**：
   - 可於頂部會議切換列「複製會議」或後臺管理任一歷史會議（含已封存場次）點擊「複製」觸發。
   - 彈出精簡視窗預填原資訊並將日期設為今日，供承辦人直接修改新會議名稱、日期與時間，並可勾選是否帶入上次的現場補登人員（預設僅帶入原正式名單）。
   - 確認建立後自動沿用地點、主持人、主辦單位、備註、浮水印設定與名單，自動清空所有舊簽名／報到時間／請假／未到／代理紀錄（不複製舊 PDF 文件），並於防覆蓋寫入鎖保護下同步至 SharePoint。

### FR-02：與會名單匯入與管理（`SetupView`）
1. **匯入模式選擇**：支援「**覆蓋現有名單**（`replace`）」與「**追加至後方**（`append`）」兩種模式。
2. **檔案拖曳與選檔匯入（`.xlsx` / `.csv`，單檔上限 10 MB）**：
   - **多工作表智慧偵測**：若檔案含多個工作表且名稱包含 `會議` / `meeting` / `info`，自動解析第一張工作表（兩欄鍵值對）更新會議基本資訊；另尋名稱含 `人員` / `名冊` / `名單` / `attendee` 之工作表解析名單。
   - **彈性欄位對應**：不區分大小寫與空白，自動辨識：
     - 姓名：`姓名`, `名字`, `與會人員`, `人員姓名`, `報到人`, `name`, `fullname`, `attendee`
     - 員工編號：`員工編號`, `員編`, `工號`, `人事編號`, `employeeid`, `empid`, `empno`, `staffid`, `badge`（選填）
     - 單位：`單位`, `所屬單位`, `部門`, `機關`, `公司`, `機構`, `unit`, `department`, `organization`, `org`, `company`（缺漏預設為 `未填寫單位`）
     - 職稱：`職稱`, `職位`, `頭銜`, `title`, `role`, `position`（選填）
     - 餐點：`餐點`, `餐飲`, `飲食`, `便當`, `葷素`, `用餐`, `飲食需求`, `餐點需求`, `meal`, `diet`, `catering`, `food`（選填）
   - **無表頭降級解析**：若未偵測到標準表頭，自動支援 5 欄（姓名／員工編號／單位／職稱／餐點）或舊版 2~4 欄（姓名／單位／職稱／餐點），並略過疑似標題列。
   - 雲端模式下先同步會議資訊（若有），再呼叫 `import_attendees` 批次寫入並重拉最新狀態以取得各筆 `spItemId`。
3. **下載 Excel 匯入範本**：產製 `會議簽到匯入範本.xlsx`，包含「會議資訊（含餐飲資訊）」與「與會人員名冊（欄位依序為：**姓名、員工編號、單位、職稱、餐點**）」雙工作表與範例資料。
4. **批次文字貼上**：每行一位，支援 Tab、半形／全形逗號、斜線 `/`、直線 `|` 分隔（`姓名, 員工編號, 單位, 職稱, 餐點`，亦向下相容省略員編格式），自動略過標題列。
5. **單筆管理與餐點統計**：支援快速新增人員（姓名＊、員工編號選填、單位＊、職稱選填、餐點提供 `葷食`/`素食`/`不需用餐` 快選或自訂輸入）、表格內行內編輯與刪除人員；管理櫃檯、手機自助與公用平板三端皆支援以員工編號即時搜尋，且於 A4 預覽、PDF 與 Excel 報到名冊呈現。
6. **批次重設操作**：
   - **清除全部簽名**（需確認）：保留名單，將所有人員狀態重設為 `pending` 並清空簽名與時間，雲端模式逐筆同步更新。
   - **還原示範資料**（需確認）：僅限本機模式使用（雲端模式會提示阻擋，避免覆寫正式資料）。

### FR-03：管理端現場簽到工作區（`CheckInView`）
1. **即時會議儀表板與 5 欄 KPI**：
   - 顯示會議名稱、日期、時間、地點、主持人與橫向出席進度條。
   - 5 欄統計數據：
     - `應到人數`（`expected`）＝ 總名單人數
     - `實到人數`（`attended`）＝ 狀態為 `checked_in` 人數
     - `請假人數`（`leave`）＝ 狀態為 `leave` 人數
     - `未到人數`（`absent`）＝ `expected - attended - leave`（包含待報到與明確標記未到者）
     - `出席率`（`rate`）＝ `expected > 0 ? Math.round((attended / expected) * 1000) / 10 : 0`（四捨五入至小數第 1 位）
2. **左側人員名冊**：
   - 支援關鍵字即時搜尋（姓名、單位、職稱、請假／未到備註）。
   - 5 態分段篩選：`全部`、`待報到`、`已報到`、`請假`、`未到`（各帶即時人數）。
   - 已報到列顯示微縮手寫簽名縮圖與 `HH:mm` 報到時間。
   - 內嵌「現場補登」摺疊表單：填寫姓名＊、單位＊、職稱（選填）後立即加入名單並選中至右側簽名區（標記 `isWalkIn: true`）。
3. **右側簽名與狀態作業台**：
   - 支援四種狀態：`pending`（待報到）、`checked_in`（已報到）、`leave`（請假）、`absent`（未到）。
   - 提供三態切換器：「已報到／簽名」、「請假」、「未到」。
   - **防呆保護（全狀態二次確認 ＋ 跨裝置雲端防誤蓋）**：不論人員目前為何種狀態，點擊「請假」、「未到」或「取消報到」皆一律彈出 `ConfirmDialog` 二次確認以防誤觸（已報到者額外以警示紅鈕提醒將清除手寫簽名）；若本機尚顯示未報到但雲端同步已啟用，確認後系統仍會先向雲端核對該員最新狀態，一旦偵測到他處（如公用平板／手機）已完成手寫簽到，立即攔截覆蓋並自動載入最新簽名紀錄。
   - **請假／未到事由面板**：提供文字備註輸入框（雲端模式 700ms 防抖自動同步），請假模式額外提供 5 個一鍵預設標籤：`公假`、`公差`、`事假`、`病假`、`派員代理`。
   - **報到後加速動線與餐飲提醒**：簽名完成後顯示已歸檔簽名預覽、報到時間、該人員個人餐點與會議餐飲資訊提醒（未設定則自動隱藏，方便工作人員現場核對發餐）、「重新簽名」、「取消報到」與一鍵切換「下一位：○○○（待報到）」。
4. **代理出席登記（三端同步支援）**：
   - 管理櫃檯（`CheckInView`）、手機掃碼（`SelfCheckInView`）與公用平板（`TabletKioskView`）皆於簽名區提供「由他人代理出席（代簽）」切換開關，勾選後必填「代理人姓名」並可選填「代理人職稱／部門」，由代理人手寫簽名完成報到。
   - 代理出席計入「實到人數（附註含代理 X 人）」與「出席率」，不重複計入應到人數；取消報到或改標請假／未到時自動清除代理欄位。
   - 手機端代理簽到後，會議文件浮水印自動帶入「`代理人姓名（代 原與會者姓名）`」。
   - PDF 簽到冊與預覽表標註「代理報到」與「`代：代理人姓名（職稱）`」；Excel 報到名冊狀態標示「`已報到（代理）`」並於備註記錄代理人，摘要表增列「其中代理人數」。
   - **SharePoint 零改欄相容**：寫入除傳送 `ProxyName` / `ProxyTitle` 外，亦自動於已報到列之 `StatusNote` 寫入 `代理：姓名（職稱）` 作為降級備份，不改現有 SharePoint 欄位結構亦可跨裝置同步。

### FR-04：高解析度手寫簽名板（`SignaturePad`）
1. **跨輸入裝置支援**：使用標準 **Pointer Events**（`onPointerDown` / `onPointerMove` / `onPointerUp` / `onPointerCancel` + `setPointerCapture`），搭配 CSS `touch-action: none` 防止手指書寫時誤觸頁面捲動，完整支援滑鼠、手指觸控、Apple Pencil 與觸控筆。
2. **自然筆觸渲染**：
   - 筆畫座標以標準化 `0..1` 儲存（視窗縮放或平板轉向時透過 `ResizeObserver` 自動無損重繪）。
   - 依據相鄰點時間差計算書寫速度，動態調整線寬係數（`0.68 ~ 1.15`），並以二次貝茲曲線（`quadraticCurveTo`）平滑銜接轉折。
   - 採最高 `3x` `devicePixelRatio` 渲染，確保 Retina 螢幕與 iPad 筆跡銳利。
3. **筆刷工具列**：
   - **墨色**：墨黑（`#0f172a`，預設）、鋼筆藍（`#1e3a8a`）。
   - **筆觸**：細（`2.4`）、標準（`3.6`，預設）、粗（`5.0`）。
   - **操作**：復原一筆（`undo`）、清除重簽（`clear`）。
4. **原比例高解析輸出規格（`exportPngDataUrl`）**：
   - 依當下簽名板真實長寬比動態建立 `2x` 高解析離屏畫布（寬 `720~1080px`、等比換算筆寬），徹底避免手機直向或平板簽名被拉寬壓扁。
   - 掃描 Alpha 通道計算筆跡緊密邊界框（Bounding Box）並加 `24px` 留白。
   - 預設以原裁切高解析度無損輸出透明背景 PNG Base64 Data URL；僅於單筆異常龐大逼近 SharePoint 多行純文字上限（`> 58,000` 字元）時才漸進微調縮放保護寫入成功。
5. **停筆 3 秒自動確認送出（三端共用 `useAutoSubmitCountdown`）**：
   - 於管理櫃檯、手機自助與公用平板三端簽名時，放開手指／滑鼠（停筆）後自動啟動 3 秒倒數（按鈕即時顯示剩餘秒數），時間到自動完成報到，解決現場簽完名忘記按送出的問題。
   - 倒數期間只要落筆續寫即立即重置倒數；另提供「取消自動送出」按鈕，且勾選代理出席但未填代理人姓名時不提前自動送出。

### FR-05：每場會議專屬 QR Code 與海報匯出（`MeetingQrModal`）
1. **雙模式切換**：
   - **手機掃碼自助簽到（與會人員）**：生成 `#checkin=<base64url>` 連結。
   - **公用平板簽到模式（報到櫃檯）**：生成 `#kiosk=<base64url>` 連結，並額外提供「**立即切換公用平板模式**」按鈕讓目前裝置直接進入 Kiosk 模式。
2. **QR Code 規格**：
   - 使用 `qrcode.toDataURL` 於前端離線產生 `560×560`、容錯等級 `M`、邊距 `2`、深藍黑（`#0f172a`）配純白底（`#ffffff`）的 QR Code。
3. **操作功能**：
   - **全螢幕投影**：進入全視窗高對比展示模式，放大顯示會議標題、時間地點、大尺寸 QR Code 與三步驟引導字樣，支援按 `ESC` 鍵退出。
   - **下載海報 PNG**：即時於 Canvas 合成 `960×1240` 高解析度直式海報（含品牌色條、自動換行會議標題、日期時間地點、邊框 QR Code、操作步驟與會議代碼），檔名為 `<會議名稱>_<手機簽到|公用平板>_QRCode.png`。
   - **複製連結**與**開新分頁預覽**。
4. **安全與開發輔助選項**：
   - **連結內含公司通行碼**（預設勾選）：掃碼後免輸通行碼直接簽到，且網址 `#` 雜湊不會傳送至網頁伺服器並在開啟瞬間清除；若需更嚴格控管可取消勾選，改由使用者手動輸入通行碼。
   - **本機開發網域提示**：當偵測到目前為 `localhost` 或 `127.0.0.1` 時，顯示可自訂網址前綴輸入框（例如填入區網 IP `http://192.168.x.x:3000/` 或正式 GitHub Pages 網址），方便以實機手機掃碼測試。
   - 若目前為本機單機模式，顯示黃色警示提醒先啟用 SharePoint 雲端同步，才能跨裝置同步名單與簽名。

### FR-06：手機掃碼自助簽到（`SelfCheckInView`）
1. **鎖定單場會議**：只呈現 QR Code 所指定的 `lockedMeetingId` 會議資訊與名單，無任何管理分頁、會議切換或刪除功能。
2. **三步驟流程**：
   - **步驟 1（尋找姓名）**：大尺寸搜尋框（支援姓名／單位／職稱）、`全部 / 待報到 / 已報到` 篩選、觸控友善名單卡片（最小高度 `68px`），並提供「現場補登」摺疊表單供未預先列冊者自行補登後直接進入簽名。
   - **步驟 2（手寫簽名）**：頂部顯示「返回名單」與所選姓名／單位／職稱供本人核對；若尚未簽到顯示全寬 `SignaturePad` 與「確認送出簽名報到」按鈕（送出中顯示 spinner 並等待 SharePoint 寫入結果）；若已報到則顯示已歸檔簽名與報到時間，「需要重新簽名」須經二次確認。
   - **步驟 3（簽到成功回執與餐飲領取資訊）**：寫入成功後切換至綠色確認卡片，呈現會議名稱、報到人員、單位職稱、精確簽到時間與已送出簽名預覽；若本場會議設有共用餐飲說明或該員有個人餐點偏好（如 `葷食`/`素食`/`不需用餐`），自動於回執卡與已報到狀態頁呈現專屬「**餐飲領取資訊**」卡片（未設定時完全隱藏），並提供「返回會議名單」按鈕。
3. **容錯狀態**：支援初次載入中畫面、找不到對應會議代碼提示（含重新載入與輸入通行碼按鈕）。

### FR-07：公用平板簽到模式（`TabletKioskView`）
1. **全螢幕報到櫃檯介面**：隱藏後台導覽與編輯刪除功能，頁首顯示「公用平板簽到模式」徽章、即時已報到進度、會議名稱與時間地點。
2. **現場排隊分流**：頁首常駐「**手機掃碼 QR Code**」按鈕，開啟該會議的手機簽到 QR Code 視窗（隱藏模式切換），讓排隊人員可直接掃平板螢幕改用手機自助簽到。
3. **多人輪流快速簽到**：
   - 左側預設篩選「待報到」（全數報到完成時自動切回「全部名單」），支援搜尋與現場補登。
   - 右側提供大面積 `SignaturePad` 與「確認完成簽到」主按鈕（高度 `50px`）。
   - 送出並寫入雲端成功後，自動清空搜尋框與選取狀態，於右側顯示 3 秒綠色歡迎橫幅「**○○○ 已完成簽到！**」，準備迎接下一位與會者；點選下一位姓名即可立即開始。
4. **防誤退出與通行碼鎖保護**：雲端模式下點擊右上角「退出公用模式」（或找不到會議時的「返回管理模式」）須經原生 `<dialog>` 驗證**公司通行碼**方可解鎖返回管理介面並清除 `sessionStorage` 鎖定狀態（純本機體驗模式則維持一般確認視窗）；若尚有待補傳離線紀錄亦會同步提醒。

### FR-08：報表預覽、列印與多格式匯出（`ReportExportView`）
1. **範圍切換**：支援切換「全部名冊」或「僅已報到」，即時反映於 A4 預覽表與 PDF 匯出（頂部導覽列「匯出 PDF 簽到冊」快捷按鈕固定匯出全部名冊）。
2. **各單位出席統計與餐飲份數統計**：依單位自動彙總應到、實到、請假、未到人數與出席率；若本場會議設有餐點資料，另顯示「**餐飲份數統計**」卡片（各餐點名單總計與已報到實領份數）。
3. **正式 A4 預覽與瀏覽器列印**：提供商務公文版型預覽（深藍頁頂飾條、6 格會議中繼資料表、5 欄統計橫幅、序號／單位／姓名職稱／報到時間／手寫簽名 5 欄表格），搭配 `@media print` 隱藏 `.no-print` 操作列直接列印。
4. **多頁 A4 PDF 簽到冊（`pdfUtils.ts`）**：
   - A4 直式（`210×297 mm`）、邊距 `14 mm`、內容寬 `182 mm`、解析度 `9.5 px/mm`（約 241 DPI）。
   - 第 1 頁含深藍頂線、會議標題（最多自動折行 2 行）、2×3 會議資訊格、5 欄出席摘要條與名冊表格；超過單頁高度時自動換頁並繪製「會議名稱 — 簽到名冊（續）」精簡頁首與重複表頭。
   - 每列高 `16.5 mm`：已報到者等比置中嵌入透明 PNG 手寫簽名；請假／未到者以藍色／紅色標註狀態與事由；未報到者繪製簽名底線供紙本補簽。
   - 每頁底部自動繪製產製時間與「第 X 頁 / 共 Y 頁」。
   - 輸出檔名：`<會議名稱>_<日期>_簽到冊.pdf`。
5. **雙工作表 Excel 歸檔（`excelUtils.ts`）**：
   - 工作表 1「**報到名冊**」：10 欄（序號、員工編號、單位、姓名、職稱、餐點、報到狀態、報到／異動時間、簽名狀態、備註）。
   - 工作表 2「**會議與出席摘要**」：會議資訊區塊（含餐飲資訊）＋ 出席率統計摘要 ＋ 各單位出席統計明細 ＋ 餐飲份數統計（名單總計／已報到實領）。
   - 輸出檔名：`<會議名稱>_<日期>_報到清單.xlsx`。

### FR-09：會前 PDF 會議文件管理與防下載線上閱讀（`SetupView` / `CheckInView` / `SelfCheckInView` / `SecurePdfViewer`）
1. **會前 PDF 文件上傳與管理（`SetupView`）**：
   - 支援拖曳與多檔選取 `.pdf` 上傳（單檔上限 **15 MB**），上傳時自動透過 `pdfjs-dist` 解析總頁數。
   - 本機模式暫存於瀏覽器 `IndexedDB`（`huiqiantong_docs_db`）；雲端模式同步呼叫 Write Flow `upload_doc` 存入 SharePoint `MeetingDocs` 文件庫（並於本機快取以利承辦人即時預覽）。
   - 提供文件清單（標題、檔名、大小、頁數、上傳時間）、承辦人線上預覽（不受到期限制）與刪除功能。
2. **自訂存取期限與現場即時控管**：
   - 每場會議可獨立設定 `DocAccessPolicy`：`enabled`（總開關）、`accessEnd`（`YYYY-MM-DDTHH:mm` 截止時間，預設自動帶入會議日期與結束時間）與 `watermarkEnabled`（是否啟用個人防外流浮水印，預設開啟）。
   - `SetupView` 提供快捷預設按鈕：`套用會議結束時間`、`自現在起 +30 分鐘`、`自現在起 +2 小時`、`今日 23:59`。
   - `CheckInView` 頂部卡片於該場會議已有文件時自動顯示即時控管列，支援一鍵「**延長 30 分鐘**」或「**立即關閉文件存取**」。
3. **手機端簽到解鎖與閱讀流程（`SelfCheckInView`）**：
   - 手機頁首新增「**手寫簽到**」與「**會議文件（N）**」雙分頁；完成手機簽到後於 `sessionStorage`（`huiqiantong_self_identity_v1`）記憶本人身分，並於簽到成功回執頁顯示「前往線上閱讀會議文件」快捷按鈕。
   - **三道閘門檢查**：
     1. 會議尚未上傳文件 → 提示尚無文件。
     2. 超過 `accessEnd` 或承辦人已手動關閉 → 顯示「目前已無文件存取權限」，禁止開啟。
     3. 尚未於本機完成簽到 → 引導前往手寫簽到；若已於公用平板完成簽到，提供「**選取本人已簽到姓名解鎖**」流程（僅列出 `checked_in` 名單），解鎖後同樣帶入本人姓名與單位做浮水印。
4. **防下載與防外流閱讀器規格（`SecurePdfViewer`）**：
   - 使用 `pdfjs-dist` 本地打包 Worker 將每一頁繪製至 HTML5 `<canvas>`，完全不暴露檔案 URL、無下載／分享／列印按鈕。
   - 阻擋右鍵選單、拖曳、文字選取、長按存圖（`-webkit-touch-callout: none`）、`Ctrl/Cmd + S / P / C` 快捷鍵與列印輸出（`no-print`）。
   - 啟用浮水印時，將半透明斜紋字樣（`僅供會議線上閱讀 · 姓名（單位）· 日期`）**直接繪製於 `<canvas>` 像素層**，無法透過修改 DOM 移除。
   - 閱讀期間每秒比對系統時間與 `accessAllowed` 狀態，一旦逾時或被承辦人關閉立即銷毀 PDF 物件並清空畫布像素；雲端模式並由 Power Automate `get_doc` 於伺服器端再次驗證期限，逾期直接回傳 HTTP `403`（`CloudDocExpiredError`）。

### FR-09A：會議議程與「今日議程與附件」行動閱讀（`SetupView` / `SelfCheckInView` / `TodayMaterialsView`）
1. **結構化會議議程編輯（`SetupView`）**：承辦人可逐項新增／編輯／上下調整順序／刪除議程（`時間段`、`議程項目＊`、`報告人／單位`、`摘要備註`），並可選擇關聯該場已上傳的 PDF；議程存入 `MeetingInfo.agenda`，雲端同步至 SharePoint `Meetings.AgendaJson`（未建欄時降級寫入 `Notes` 的 `---AGENDA---` 標記）。
2. **PDF 文件分類**：上傳時可選 `簡報投影片`／`會議附件`／`會議議程 PDF`（`MeetingDocument.category`），清單內可隨時改分類（雲端呼叫 Write Flow `update_doc`），分類存入 `MeetingDocs.DocCategory`。承辦人仍以 PDF 為唯一上傳格式。
3. **解鎖規則**：**議程文字免簽名即可閱讀**；所有 PDF（議程 PDF、投影片、附件，含議程項目關聯之文件）須完成手寫簽到（或於已簽到名單選取本人）後，且在存取期限內方可於防下載閱讀器開啟。
4. **手機掃碼頁三頁籤（`SelfCheckInView`）**：`手寫簽到`｜`會議議程`｜`附件投影片`；附件頁依分類分組；簽到成功回執提供「閱讀會議附件與投影片」與「查看會議議程」捷徑。共用邏輯抽離於 `MeetingMaterialsPanel.tsx`（`AgendaTimelinePanel`、`DocumentsGatePanel`）。
5. **公開「今日議程與附件」分頁（`TodayMaterialsView`）**：簽到模式與管理模式導覽列皆新增此分頁（供主網址／iOS 加入主畫面的網頁 App 使用）；自動帶出今日會議（同日多場可下拉切換，亦可切換其他啟用中會議），分「會議議程」與「附件與投影片」兩子分頁，規則同第 3 點，並提供「前往簽到」捷徑。
6. **閱讀器強化（`SecurePdfViewer`）**：分類為投影片時預設「整頁適應」，亦可切換「適應寬度」；手機單指左右滑動換頁（放大後停用以免與捲動衝突）；仍維持純畫布渲染、無下載／列印、畫布浮水印與逾期即時清空。

### FR-10：SharePoint 雲端同步與初始化公司通行碼驗證（`CloudSyncView` / `PasscodeInitModal`）
1. **URL 預設常數優先順序**：
   1. 本機進階設定覆寫值（`config.readUrl` / `config.writeUrl`，若與預設相同則正規化為空字串 `''`，確保未來更新預設常數時裝置自動跟進）
   2. 環境變數 `import.meta.env.VITE_READ_FLOW_URL` / `import.meta.env.VITE_WRITE_FLOW_URL`（由本機 `.env` 或 GitHub Actions Secrets 於建置時注入）
   3. 程式碼常數 `FALLBACK_READ_FLOW_URL` / `FALLBACK_WRITE_FLOW_URL`（位於 `src/utils/cloudSync.ts`）
2. **初始化通行碼驗證彈窗（`PasscodeInitModal`）**：
   - 僅於系統初始化時檢查：若未啟用雲端同步、通行碼為空或無有效流程 URL，自動彈出驗證視窗。
   - 使用者輸入「公司通行碼」並點「驗證並啟用雲端同步」，系統立即呼叫 Read Flow（帶入 `{ passcode }`），驗證成功直接套用取回之會議資料（透過 `skipNextImmediatePullRef` 避免重複拉取一次），並將設定記憶於 `localStorage`，後續重開免再輸入。
   - 保留「暫以本機模式使用」按鈕供離線或試用。
   - 若後續任何讀取／寫入請求回傳 HTTP `401` 或 `403`，拋出 `CloudAuthError`，自動暫停輪詢並重新彈出視窗顯示錯誤訊息要求重新驗證。
3. **精簡版「雲端連線」設定頁**：
   - 主表單僅保留 2 個欄位：「1. 公司內部通行碼（含顯示／隱藏切換）」與「2. 多台平板自動同步頻率（每 10 秒預設／每 15 秒／每 30 秒／每 60 秒／僅手動）」。舊裝置若曾存過小於 10 秒的間隔會自動升級為 10 秒。
   - 提供預設收合的「**進階設定：檢視／覆寫流程 HTTP URL**」區塊，即時顯示目前端點狀態徽章（`使用系統預設常數`／`已使用自訂覆寫網址`／`尚未配置預設常數`）與「還原預設常數」按鈕。
   - 提供「複製平板快速連線網址（`#connect=`）」與「切回本機模式」功能。
   - 內建 4 分頁互動式建置指南（SharePoint 清單欄位表、讀取流程步驟與一鍵複製 JSON Schema、寫入流程 5 個 Switch Case 與 Schema、GitHub Pages Secrets 部署教學）。
4. **防覆蓋輪詢最佳化（Anti-Overwrite Sync Guard）**：
   - **分頁感知暫停**：當使用者位於「會議與名單設定（`setup`）」或「雲端連線（`cloud`）」編輯分頁時，自動暫停背景輪詢並於工具列提示「編輯中已暫停自動刷新」（仍可手動點「立即同步」）。
   - **寫入鎖與冷卻期**：凡有任何雲端寫入進行中（`inFlightWritesRef > 0`）、防抖計時器待執行或寫入完成後 2.5 秒冷卻期內，自動略過背景輪詢。
   - **版本序號（`writeEpochRef`）與通行碼比對過期丟棄**：若背景輪詢已發出但在回應前使用者有新增／編輯操作或已切換其他單位／總管理員通行碼（`activePasscodeRef` 不符），系統自動丟棄該次過期回應，徹底避免新會議、輸入內容或切換後之單位身分被舊請求覆蓋洗掉。
   - **可見度偵測與流量節流防限速（Throttling Protection）**：定時輪詢僅在 `document.visibilityState === 'visible'` 且無進行中請求時觸發；**手機自助簽到模式（`self_checkin`）僅於開啟網頁／重新掃碼（`hashchange`）與手動點「更新」時拉取名單，不進行背景輪詢**；電腦與公用平板預設每 **10 秒**同步一次，若遇雲端逾時或 HTTP `429` / `5xx` 則自動啟動指數退避（10s → 20s → 40s → 80s → 最長 120s），成功後立即恢復正常頻率。手機掃碼若初始載入逾時，會明確顯示「雲端暫時忙碌或連線逾時」與重試按鈕。
5. **斷網離線暫存與自動補傳（Offline Queue & Snapshot Cache，涵蓋全三端）**：
   - **全端共用保護**：管理櫃檯（`CheckInView` / `MeetingSwitcherBar`）、公用平板（`TabletKioskView`）與手機掃碼（`SelfCheckInView`）共用 `pushAttendeeToCloud` 寫入管線。凡遇到離線（`navigator.onLine === false`）、連線失敗、15 秒逾時或暫時性伺服器錯誤（HTTP `429` / `5xx`），自動將該筆簽到／補登／代理／狀態異動寫入 IndexedDB（`huiqiantong_offline_db` 的 `pending_attendees`），以 `${meetingCode}::${attendee.id}` 為鍵自動去重（例如現場補登後緊接著手寫簽名或離線重簽，只保留最新完整紀錄）。
   - **通行碼過期不掉單**：若寫入瞬間遇 HTTP `401/403`（`CloudAuthError`），亦會先將該筆簽到暫存於 IndexedDB 再彈出通行碼視窗，重新驗證成功後立即自動補傳。
   - **離線會議名單快取（`cloud_snapshot`）**：每次雲端同步或異動皆自動將最新會議與名單快照存於 IndexedDB，即使斷網期間誤觸重新整理，重新載入後仍可立即還原會議名單並疊加所有未補傳簽名。
   - **先補傳再拉取（Flush-Before-Pull）與疊加保護**：網路恢復（`online` 事件）、每 10 秒背景重試或手動點「立即同步」／「待補傳 N 筆」時，皆依 FIFO 順序補傳至 SharePoint；拉取遠端資料前必先嘗試補傳，且 `applyRemoteMeetings` 恆透過 `overlayPendingQueueOnMeetings()` 疊加未補傳紀錄，絕不被舊資料覆蓋。
   - **三端即時狀態回饋**：離線時頁首顯示琥珀色「目前離線 · 自動暫存」徽章與「待補傳 N 筆」一鍵補傳按鈕；公用平板簽名完成 3 秒畫面與手機成功回執皆明確告知「已暫存於本機，恢復連線後自動補傳」；公用平板退出時若仍有待補傳紀錄，確認視窗會主動提醒。

### FR-11：後臺管理（全系統會議紀錄 ＋ 雲端連線設定，須通行碼解鎖）
1. **模式隔離與通行碼鎖（`AdminUnlockModal`）**：
   - 公開主頁面預設為極簡「**簽到模式**」，隱藏所有設定、報表匯出、後臺管理與雲端設定入口。
   - 點擊右上角「**🔒 管理模式**」彈出原生 `<dialog>` 驗證視窗：若已配置環境變數 `VITE_ADMIN_PASSCODE`（`.env` / GitHub Secrets），驗證此獨立管理密碼；未配置時自動沿用公司通行碼（若尚未連線雲端則即時向 Read Flow 驗證）。
   - 解鎖狀態僅存於該分頁之 `sessionStorage`（`huiqiantong_admin_unlocked_v1`），關閉分頁自動重新鎖定，並隨時可點擊頂部「**返回簽到模式**」或後臺「**立即鎖定**」一鍵鎖回。
   - 解鎖後進入「**後臺管理**」可切換雙子分頁：「**全系統會議紀錄**」與「**雲端連線設定**」（原頂部獨立之「雲端連線」分頁已收斂至此）。
2. **全系統 5 欄 KPI 總覽**：跨全部會議（含啟用與已封存）即時彙總「累計總會議場次（啟用／封存數）」、「累計應到人次」、「累計實到人次」、「整體平均出席率」與「累計線上會議文件數」。
3. **歷史會議查詢與排序**：
   - 支援關鍵字搜尋（會議名稱、主辦單位、主持人、地點、會議代碼）。
   - 支援狀態篩選（全部／啟用／已封存）、日期區間篩選（全部期間／本月／近三個月／今年度）與排序（依會議日期、最後異動、出席率、實到人數）。
   - 時間戳記自動讀取自訂 `CreatedAt`／`UpdatedAt` 或 SharePoint 內建 `Created`／`Modified` 欄位。
4. **封存保留與單場快捷操作**：
   - **封存／還原（`active` ↔ `archived`）**：封存後自日常 `MeetingSwitcherBar` 下拉選單隱藏，永久保留於後臺清單；從後臺點擊「開啟」仍可檢視或匯出。
   - 每列提供「開啟」、「設定」、「下載 PDF」、「匯出 Excel」、「封存／還原」與「永久刪除（二次確認）」。
5. **全系統會議總表 Excel 匯出（`exportAllMeetingsSummaryExcel`）**：
   - 匯出雙工作表檔案 `玄墨議錄_全系統會議紀錄總表_YYYY-MM-DD.xlsx`：工作表 1「全系統會議紀錄」（17 欄明細）、工作表 2「使用統計摘要」（全系統彙總 ＋ 各主辦單位使用場次與平均出席率）。

### FR-12：圖文並茂使用者說明手冊與三端即時操作導引（`UserGuideView` / `QuickHelpModal`）
1. **管理端「使用手冊」分頁（`guide`）**：
   - 位於頂部導覽列（採 `React.lazy` 程式碼拆分不增加首屏載入負擔），支援一鍵依角色切換檢視「完整手冊」、「會議承辦人」、「現場工作人員」、「與會同仁」與「常見問題 FAQ」。
   - 內建系統全景流程 SVG 圖解、6 大章節對應真實系統配色之擬真介面微縮示意圖（涵蓋首次通行碼驗證、新建／複製會議、餐飲設定、新版含員工編號 Excel 範本、PDF 防下載浮水印文件、手機 4 步驟簽到、公用平板與斷網離線暫存補傳、櫃檯控管與報表歸檔）。
   - 提供 10 題原生語意 `<details>`/`<summary>` 實務 FAQ 手風琴、各章節快速跳轉功能按鈕，以及一鍵「列印／另存 PDF 手冊」（搭配 `@media print` 換頁保護 `.print-avoid-break`）。
2. **手機自助與公用平板即時「？操作說明」彈窗（`QuickHelpModal`）**：
   - 於 `SelfCheckInView` 與 `TabletKioskView` 頁首提供精簡「說明／操作說明」按鈕，以原生 `<dialog>` 彈出針對該模式設計的 3 步驟重點圖解，不跳離當前簽到畫面。

---

## 6. 資料模型與儲存規格

### 6.1 核心 TypeScript 型別

```ts
export type AttendanceStatus = 'pending' | 'checked_in' | 'leave' | 'absent';
export type WorkspaceTab = 'checkin' | 'setup' | 'export' | 'cloud';
export type AppViewMode = 'admin' | 'self_checkin' | 'tablet_kiosk';

export interface MeetingInfo {
  title: string;
  date: string;       // YYYY-MM-DD
  time: string;       // e.g. "14:00 - 16:30"
  location: string;
  host: string;
  organizer: string;
  notes: string;
}

export interface Attendee {
  id: string;                // 唯一人員代碼（AttendeeCode）
  spItemId?: number;         // SharePoint List Item ID
  name: string;
  unit: string;
  title?: string;
  checkedIn: boolean;        // 相容舊版布林旗標
  status?: AttendanceStatus; // 四態主欄位
  statusNote?: string;       // 請假／未到事由
  checkedInAt?: string;      // YYYY-MM-DD HH:mm:ss
  signatureDataUrl?: string; // 透明背景 PNG Data URL (<20KB)
  isWalkIn?: boolean;        // 是否現場補登
}

export interface MeetingRecord {
  id: string;        // 唯一會議代碼（MeetingCode）
  spItemId?: number; // SharePoint List Item ID
  info: MeetingInfo;
  attendees: Attendee[];
}

export interface CloudSyncConfig {
  enabled: boolean;
  readUrl: string;         // 空字串代表自動使用 DEFAULT_READ_FLOW_URL
  writeUrl: string;        // 空字串代表自動使用 DEFAULT_WRITE_FLOW_URL
  passcode: string;        // 公司通行碼（請求驗證參數）
  pollIntervalSec: number; // 0 | 4 | 5 | 8 | 15
}
```

### 6.2 瀏覽器儲存鍵值表

| 儲存空間 | Key 名稱 | 用途說明 |
| --- | --- | --- |
| `localStorage` | `huiqiantong_meetings_v2` | 本機單機模式之多場會議陣列與 `activeMeetingId`（雲端啟用時不覆寫）。 |
| `localStorage` | `huiqiantong_meeting_checkin_v1` | 舊版單場會議相容鍵值，初次載入若無 v2 資料會自動遷移至 v2。 |
| `localStorage` | `huiqiantong_cloud_config_v1` | 儲存 `CloudSyncConfig`（啟用狀態、通行碼、輪詢頻率與選填自訂 URL 覆寫）。 |
| `sessionStorage` | `huiqiantong_session_mode_v1` | 紀錄當前分頁鎖定模式 `{ mode: 'self_checkin' \| 'tablet_kiosk', meetingId }`，防止重新整理跳回管理介面。 |
| `sessionStorage` | `huiqiantong_session_cloud_config_v1` | 隔離儲存手機掃碼（`#checkin=`）與公用平板（`#kiosk=`）取得之當次工作階段雲端連線設定，不寫入 `localStorage`，關閉分頁即清除。 |
| `sessionStorage` | `huiqiantong_admin_unlocked_v1` | 紀錄當前分頁是否已通過管理通行碼解鎖「管理模式」（`'1'`），關閉分頁即自動重新鎖定回到公開簽到模式。 |
| `sessionStorage` | `huiqiantong_self_identity_v1` | 紀錄手機自助模式已驗證簽到之與會者身分 `{ meetingId, attendeeId, name, unit }`，用於解鎖會議文件與浮水印顯示。 |
| `IndexedDB` | `huiqiantong_docs_db` (`pdf_files`) | 儲存本機模式與上傳快取之 PDF 文件二進位內容（`ArrayBuffer`），以 `docId` 為鍵，刪除文件或會議時同步清理。 |
| `IndexedDB` | `huiqiantong_offline_db` (`pending_attendees` / `cloud_snapshot`) | `pending_attendees` 儲存斷網待補傳之簽到／補登紀錄（鍵 `${meetingCode}::${attendee.id}` 自動去重，含簽名 PNG）；`cloud_snapshot` 快取最新雲端會議清單供斷網重整時還原。 |

### 6.3 SharePoint Lists 資料庫結構

#### 清單 A：`Meetings`（會議主檔）
| 內部欄名 | SharePoint 類型 | 用途 |
| --- | --- | --- |
| `ID` | 系統內建整數 | SharePoint 項目主鍵（對應 `spItemId`） |
| `Title` | 內建單行文字 | 會議名稱 |
| `MeetingCode` | 單行文字 | 會議唯一編號（對應 `MeetingRecord.id`） |
| `MeetingDate` | 單行文字 | 會議日期（`YYYY-MM-DD`） |
| `MeetingTime` | 單行文字 | 會議時間 |
| `Location` | 單行文字 | 會議地點 |
| `Host` | 單行文字 | 主持人 |
| `Organizer` | 單行文字 | 主辦單位 |
| `Notes` | 多行純文字 | 會議備註 |
| `DocAccessEnabled` | 單行文字 | 是否開放會議文件線上閱讀（`'true'` / `'false'`） |
| `DocAccessEnd` | 單行文字 | 文件存取截止時間（`YYYY-MM-DDTHH:mm`） |
| `DocWatermarkEnabled` | 單行文字 | 是否於文件疊加個人浮水印（`'true'` / `'false'`） |
| `MeetingStatus` | 單行文字 | 選填：`'active'`（啟用）／`'archived'`（後臺封存） |
| `CreatedAt` / `UpdatedAt` | 單行文字 | 選填：建立與最後異動時間（未建立時自動讀取 SharePoint 內建 `Created` / `Modified`） |
| `AgendaJson` | 多行純文字 | 選填：結構化會議議程 JSON 陣列（`id`、`time`、`topic`、`presenter`、`description`、`linkedDocId`）；未建欄位時自動以 `Notes` 內 `---AGENDA---` 標記降級備份 |

#### 清單 B：`Attendees`（人員與簽到紀錄）
| 內部欄名 | SharePoint 類型 | 用途 |
| --- | --- | --- |
| `ID` | 系統內建整數 | SharePoint 項目主鍵（對應 `spItemId`） |
| `Title` | 內建單行文字 | 與會人員姓名 |
| `AttendeeCode` | 單行文字 | 人員唯一編號（對應 `Attendee.id`） |
| `MeetingCode` | 單行文字 | 所屬會議編號（外鍵關聯） |
| `Unit` | 單行文字 | 所屬單位 |
| `JobTitle` | 單行文字 | 職稱（選填） |
| `CheckStatus` | 單行文字 | `pending` / `checked_in` / `leave` / `absent` |
| `StatusNote` | 單行文字 | 請假或未到事由 |
| `CheckedInAt` | 單行文字 | 報到或異動時間（`YYYY-MM-DD HH:mm:ss`） |
| `SignatureData` | 多行純文字 | 壓縮後手寫簽名 PNG Data URL（`<20KB`） |
| `IsWalkIn` | 單行文字 | 是否現場補登（`'true'` / `'false'`） |

#### 文件庫 C（選用，雲端 PDF 會議文件）：`MeetingDocs`
| 內部欄名 | SharePoint 類型 | 用途 |
| --- | --- | --- |
| `ID` | 系統內建整數 | SharePoint 項目主鍵（對應 `spItemId`） |
| `DocId` | 單行文字 | 文件唯一代碼（對應 `MeetingDocument.id`） |
| `MeetingCode` | 單行文字 | 所屬會議編號（外鍵關聯） |
| `Title` | 內建單行文字 | 文件顯示名稱 |
| `FileName` | 單行文字 | 原始 `.pdf` 檔名 |
| `FileSize` | 數字 | 檔案大小（Bytes） |
| `PageCount` | 數字 | PDF 總頁數 |
| `UploadedAt` | 單行文字 | 上傳時間（`YYYY-MM-DD HH:mm:ss`） |
| `DocCategory` | 單行文字 | 文件分類：`agenda`（會議議程 PDF）／`slides`（簡報投影片）／`attachment`（會議附件，預設） |

---

## 7. API 整合與網址雜湊編碼契約

### 7.1 Read Flow（HTTP POST）
- **請求標頭**：`Content-Type: application/json`
- **請求主體**：
  ```json
  { "passcode": "<公司通行碼>" }
  ```
- **成功回應（HTTP 200）**：直接相容 SharePoint「取得項目（Get items）」原始陣列或 `{ value: [...] }` 結構：
  ```json
  {
    "ok": true,
    "meetings": [ { "ID": 1, "MeetingCode": "...", "Title": "...", ... } ],
    "attendees": [ { "ID": 10, "AttendeeCode": "...", "MeetingCode": "...", "Title": "...", ... } ]
  }
  ```
- **驗證失敗（HTTP 401 / 403）**：前端拋出 `CloudAuthError`，暫停輪詢並彈出通行碼驗證視窗。

### 7.2 Write Flow（HTTP POST）
- **請求標頭**：`Content-Type: application/json`
- **共用驗證參數**：所有寫入請求皆於頂層帶入 `"passcode": "<公司通行碼>"` 與 `"action"`。
- **支援之 5 種 `action`**：

| `action` | 請求主要欄位 | 預期行為與回應 |
| --- | --- | --- |
| `upsert_meeting` | `spItemId`（0 表新增）, `meeting: { MeetingCode, Title, MeetingDate, MeetingTime, Location, Host, Organizer, Notes }` | 新增或更新 `Meetings` 清單項目，回傳 `{ ok: true, spItemId }`。 |
| `delete_meeting` | `spItemId`, `meetingCode` | 刪除 `Meetings` 該項目及所有同 `MeetingCode` 的 `Attendees` 項目。 |
| `upsert_attendee` | `spItemId`（0 表新增）, `attendee: { AttendeeCode, MeetingCode, Title, Unit, JobTitle, CheckStatus, StatusNote, CheckedInAt, SignatureData, IsWalkIn }` | 涵蓋手寫簽到、請假、未到、事由更新、編輯與現場補登；回傳 `{ ok: true, spItemId }`。 |
| `import_attendees` | `meetingCode`, `mode`（`replace` \| `append`）, `attendees: [...]` | 若 `mode === 'replace'` 先刪除該會議舊名單，再逐筆建立新名單。 |
| `delete_attendee` | `spItemId`, `meetingCode`, `attendeeCode` | 依 `spItemId` 刪除 `Attendees` 項目。 |
| `update_doc` | `spItemId`, `meetingCode`, `doc: { DocId, MeetingCode, Title, DocCategory }` | 更新 `MeetingDocs` 檔案的顯示名稱與分類，回傳 `{ ok: true }`。 |
| `upload_doc` | `meetingCode`, `doc: { DocId, MeetingCode, Title, FileName, FileSize, PageCount, UploadedAt, DocCategory }`, `contentBase64` | 將 Base64 轉二進位存入 `MeetingDocs` 文件庫並更新屬性，回傳 `{ ok: true, spItemId }`。 |
| `delete_doc` | `spItemId`, `meetingCode`, `docId`, `fileName` | 依 `spItemId` 刪除 `MeetingDocs` 檔案。 |
| `get_doc` | `spItemId`, `meetingCode`, `docId`, `fileName` | 伺服器端先檢查 `DocAccessEnabled` 與 `DocAccessEnd`：若已關閉或逾時回傳 HTTP `403`；有效則回傳 `{ ok: true, contentBase64 }` 或 SharePoint 原生 `{ fileContent: { $content } }`。 |

### 7.3 URL Hash 編碼契約（Base64URL UTF-8 JSON）
所有連結皆採 URL Hash（`#...`），不經過 HTTP Request 傳送給靜態主機，並在前端載入解析完成後立即透過 `window.history.replaceState` 清除網址列敏感資訊：

| Hash 前綴 | JSON 載荷結構 | 用途 |
| --- | --- | --- |
| `#connect=<b64>` | `{ p: passcode, i: pollIntervalSec }` | 管理端／多台裝置快速配對連線（不接受端點 URL 覆寫） |
| `#checkin=<b64>` | `{ m: meetingId, p?: passcode }` | 手機掃碼自助簽到（鎖定單場會議，憑證僅存 `sessionStorage`） |
| `#kiosk=<b64>` | `{ m: meetingId, p?: passcode, i?: pollIntervalSec }` | 公用平板簽到模式（鎖定單場會議，憑證僅存 `sessionStorage`） |

---

## 8. 非功能性需求（Non-Functional Requirements）

### 8.1 安全性與機密保護
- **原始碼零機密與無 `innerHTML`**：正式 Power Automate HTTP Trigger URL 與公司通行碼絕不寫入公開 Git 儲存庫；`.gitignore` 已忽略 `.env*`（僅保留 `.env.example`），正式部署透過 GitHub Actions Secrets 注入；全專案零 `innerHTML` / `dangerouslySetInnerHTML` / `eval()`，且進階設定 placeholder 不暴露預設端點之 SAS 簽章。
- **防端點劫持與白名單驗證**：全面移除 `#connect=`、`#checkin=`、`#kiosk=` 網址 Hash 的自訂 URL 覆寫欄位，並於 `validateFlowUrl()` 強制檢查所有讀取／寫入端點須為 `https://` 且屬於合法 Microsoft Power Automate / Azure Logic Apps 網域白名單（`*.logic.azure.com`、`*.powerplatform.com`、`*.flow.microsoft.com` 或建置期預設常數）。
- **掃碼憑證與離線快取最小權限隔離**：頁面載入瞬間即從瀏覽器網址列移除 Hash；手機自助（`self_checkin`）與公用平板（`tablet_kiosk`）掃碼取得之連線設定僅存於當次分頁的 `sessionStorage`（不寫入 `localStorage`），且 IndexedDB `cloud_snapshot` 僅快取該單一鎖定會議，不留存全公司其他會議紀錄。
- **介面隔離與公用平板退出鎖**：手機自助模式移除「返回主系統」入口；公用平板模式於雲端同步狀態下退出管理介面須輸入正確**公司通行碼**驗證。
- **Excel 公式注入防護與安全解析**：改用 `exceljs` 取代存在高風險弱點之舊版 `xlsx@0.18.5`（限制匯入 `.xlsx`/`.csv` 且單檔 ≤ 10 MB），所有匯出文字儲存格皆經 `sanitizeExcelCell()` 防範 `=`, `+`, `-`, `@` 公式注入。
- **生產環境 CSP 與精簡相依**：`index.html` 採 `referrer="no-referrer"`，`vite.config.ts` 於正式建置自動注入嚴格 `Content-Security-Policy`（限定 `script-src 'self'`、`object-src 'none'` 與 Microsoft Power Automate `connect-src`）；已移除未使用的後端／範本相依套件縮小攻擊面。

### 8.2 效能與擴充容量
- **程式碼拆分（Code-Splitting）**：採 `React.lazy()` 與動態 `import()` 拆分各分頁視圖、彈窗及重型套件（`jsPDF`、`xlsx`、`pdfjs-dist`、`qrcode`），主初始腳本控制在約 `280 KB`（gzip `~88 KB`，較合併前縮減逾 84%），確保手機掃碼快速開啟。
- **簽名圖容量控制**：透過自動裁切與寬度上限 `480px`，確保每筆簽名 PNG Data URL 低於 `20KB`，滿足 SharePoint 單欄 `64KB` 上限且加速多機輪詢傳輸。
- **手機端輕量讀取模式與 5,000 筆分頁（Lite Mode & Pagination）**：手機自助簽到模式（`self_checkin`）呼叫讀取流程時自動帶入 `lite: true`，後端以 `Select` 過濾掉 `SignatureData` 僅回傳姓名、單位、報到狀態與時間（節省 95%+ 傳輸量並保護他人簽名隱私）；電腦管理端與公用平板模式維持完整載入簽名圖檔。`會簽通-讀取流程` 之 `取得項目 人員` 亦啟用分頁（上限 5,000 筆）突破預設 100 筆限制。
- **流量節制**：文字連續編輯採 `700ms` Debounce；手機自助簽到取消背景輪詢改為按需更新；電腦與平板定時輪詢預設 10 秒、偵測 `document.visibilityState === 'visible'`、具請求重入鎖（`isSyncingRef`）與失敗指數退避保護（最長 120 秒）。
- **大名單支援**：建置指南明確建議 SharePoint `Get items` 開啟分頁上限 `5000` 筆，可同時承載數十場會議與數千筆報到紀錄。

### 8.3 響應式、觸控與無障礙設計
- **響應式、PWA 桌面 App 化與安全區適配**：支援手機直式（`self_checkin` 單欄）、平板橫／直式（`tablet_kiosk` 與 `CheckInView` 雙欄）與桌面寬螢幕（最大寬度 `1360px` / `1400px`）；配置 `manifest.webmanifest`（`display: "standalone"`）、`apple-mobile-web-app-capable`、180/192/512px 專屬圖示與零依賴 Service Worker（`sw.js`），支援 iPhone/iPad Safari「加入主畫面」及 Android/Chrome 安裝為全螢幕獨立 App 並離線啟動外殼；透過 `viewport-fit=cover`、`env(safe-area-inset-*)` 與 `scroll-padding-top` 避免瀏海、底部手勢列與吸頂導覽列遮擋內容或焦點。
- **原生對話框與防捲動穿透**：全部 5 個彈窗採用原生 `<dialog>` 搭配 `showModal()`，以 `overscroll-behavior: contain` 防止背景穿透捲動，無需手動實作焦點鎖，並自動歸還焦點。
- **觸控與排版最佳化**：所有主要按鈕與清單項目符合 `min-h-[38px]` 至 `min-h-[72px]` 觸控目標高度，簽名區禁止觸控滾動干擾（`touch-action: none`）；標題套用 `text-wrap: balance`、內文套用 `text-wrap: pretty` 並支援 `prefers-reduced-motion`。
- **無障礙與安全標頭**：提供鍵盤「跳至主要內容」Skip Link、隨分頁與會議切換自動更新 `document.title`、導覽列 `aria-current="page"`、表格 `<th scope="col">` 與鍵盤可捲動區；`index.html` 配置 `strict-origin-when-cross-origin` Referrer 政策與外部字型 `referrerpolicy="no-referrer"`。

### 8.4 建置與部署環境
- **Node.js**：建議 Node.js v22 LTS 或以上（CI 工作流程採用 `node-version: 22`）。
- **本機開發指令**：
  - 安裝相依：`npm install --legacy-peer-deps`
  - 啟動開發：`npm run dev`（預設 `http://localhost:3000/` 與區網 `--host=0.0.0.0`）
  - 型別檢查：`npm run lint`（`tsc --noEmit`）
  - 正式建置：`npm run build`（產出至 `dist/`）
- **CI/CD**：`.github/workflows/deploy-pages.yml` 於推送至 `main` 分支時自動注入 `VITE_READ_FLOW_URL`、`VITE_WRITE_FLOW_URL` 並部署至 GitHub Pages。

---

## 9. 核心驗收標準（Acceptance Criteria）

1. **初始化連線驗證**：
   - 首次開啟系統且尚未儲存通行碼時，自動彈出 `PasscodeInitModal`。
   - 輸入正確公司通行碼後立即連線 Read Flow 並進入主畫面，重新整理頁面不再重複詢問；輸入錯誤通行碼（HTTP 401/403）時清楚顯示錯誤訊息。
   - 未連線時可點選「暫以本機模式使用」，正常操作所有本機示範與匯出功能。
2. **每場會議專屬 QR Code 與手機自助簽到**：
   - 切換不同會議後點選「會議 QR Code」，皆產生對應各自 `meeting.id` 的專屬 QR Code，且可下載含會議名稱與 QR Code 的 PNG 海報與切換全螢幕投影。
   - 手機掃描後進入鎖定單場會議的 `SelfCheckInView`，可搜尋找到自己姓名、完成手寫簽名送出並看見「簽到成功！」回執；管理端與公用平板於下一次輪詢自動同步顯示已報到與簽名縮圖。
3. **公用平板簽到模式**：
   - 透過工具列「公用平板模式」或掃描平板 QR Code 皆可進入 `TabletKioskView`，隱藏所有後台管理功能。
   - 多位與會人員可連續點選姓名→手寫簽名→送出→顯示 3 秒成功橫幅→自動歸零供下一位簽到；點選右上角可顯示該場會議手機掃碼 QR Code 分流。
4. **報表與歸檔品質**：
   - 匯出之 PDF 簽到冊正確顯示繁體中文、5 欄 KPI、多頁自動換頁與續頁表頭、等比置中手寫簽名影像與頁碼。
   - 匯出之 Excel 包含「報到名冊」與「會議與出席摘要」雙工作表，數據與畫面上總體及各單位統計完全一致。

---

## 10. 未來可擴充方向（Roadmap 建議）

- **進階防代簽／防誤簽機制**：可選開啟「手機簽到前驗證工號／手機末三碼」或「同一手機裝置限簽一次」防呆選項。
- **第二階段前後端雙層權限分離（Power Automate 升級）**：將管理員通行碼與每場會議獨立簽到權杖（`MeetingToken`）分離，並於 Read Flow 針對手機／平板端只回傳單場名單，進一步落實伺服器端個資最小化。
- **會議層級 Read Flow 篩選**：當年度累積超過數百場會議時，於 Read Flow 支援傳入可選 `meetingCode` 參數，讓手機掃碼只下載該場會議名單以進一步提升載入速度。
