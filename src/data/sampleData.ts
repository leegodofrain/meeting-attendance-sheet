import type { Attendee, MeetingInfo } from '../types/meeting';

export const DEFAULT_MEETING_INFO: MeetingInfo = {
  title: '2026 年度智慧城市與數位治理跨局處聯席會議',
  date: '2026-11-24',
  time: '14:00 - 16:30',
  location: '市政大樓 301 國際會議廳',
  host: '林副秘書長 志明',
  organizer: '資訊發展局 數位治理科',
  notes: '請各位與會代表於會議開始前完成簽到，議程資料已同步置於座位席次。',
  cateringInfo: '會後 16:30 於 301 會議廳門口報到處領取精緻餐盒與茶飲。',
  agenda: [
    {
      id: 'ag-demo-1',
      time: '14:00 - 14:15',
      topic: '主席致詞與上次會議決議執行情形追蹤',
      presenter: '林副秘書長 / 數位治理科',
      description: '確認前次跨局處數位化指標進度與待協助事項。',
    },
    {
      id: 'ag-demo-2',
      time: '14:15 - 15:10',
      topic: '專題報告：2026 年度資安零信任與無紙化簽核推動藍圖',
      presenter: '資訊發展局 陳怡君 專門委員',
      description: '涵蓋行動端無紙化會議、跨局處資料交換與權限控管實作。',
    },
    {
      id: 'ag-demo-3',
      time: '15:10 - 16:00',
      topic: '各局處提案討論與資源協調',
      presenter: '交通運輸局 / 財政局 / 民政局',
      description: '請各提案單位簡要說明預計時程與預算需求。',
    },
    {
      id: 'ag-demo-4',
      time: '16:00 - 16:30',
      topic: '臨時動議與主席裁示',
      presenter: '全體與會代表',
    },
  ],
};

/**
 * Creates a clean, natural calligraphic stroke preview on an offscreen canvas
 * so first-time users can immediately inspect signed rows & PDF exports.
 */
function createSampleSignature(seed: number): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.strokeStyle = '#0f172a';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const presets: Array<Array<Array<[number, number]>>> = [
    // Signature style 1 (fluent cursive strokes)
    [
      [[78, 96], [116, 62], [148, 56], [122, 108], [154, 114], [186, 78]],
      [[198, 66], [228, 62], [210, 104], [242, 98], [268, 72]],
      [[276, 62], [298, 108], [326, 74], [358, 96], [398, 86]],
    ],
    // Signature style 2 (crisp executive strokes)
    [
      [[88, 64], [142, 58], [114, 116], [156, 104]],
      [[174, 72], [202, 56], [224, 96], [254, 68], [244, 114]],
      [[272, 84], [312, 76], [302, 110], [344, 94], [386, 102]],
    ],
    // Signature style 3 (flowing horizontal sweep)
    [
      [[82, 82], [134, 64], [116, 112], [164, 88]],
      [[182, 58], [198, 108], [226, 76], [248, 104]],
      [[268, 74], [316, 68], [294, 102], [352, 96], [396, 82]],
    ],
  ];

  const strokes = presets[seed % presets.length];
  strokes.forEach((points, strokeIdx) => {
    ctx.beginPath();
    ctx.lineWidth = strokeIdx === 0 ? 4.2 : 3.6;
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i++) {
      const xc = (points[i][0] + points[i + 1][0]) / 2;
      const yc = (points[i][1] + points[i + 1][1]) / 2;
      ctx.quadraticCurveTo(points[i][0], points[i][1], xc, yc);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
  });

  return canvas.toDataURL('image/png');
}

export function createSampleAttendees(): Attendee[] {
  return [
    {
      id: 'att-01',
      employeeId: 'A01024',
      name: '陳怡君',
      unit: '資訊發展局',
      title: '專門委員',
      checkedIn: true,
      checkedInAt: '2026-11-24 13:48:12',
      signatureDataUrl: createSampleSignature(0),
      mealPreference: '葷食',
    },
    {
      id: 'att-02',
      employeeId: 'A01088',
      name: '張家豪',
      unit: '交通運輸局',
      title: '智慧交通科科長',
      checkedIn: true,
      checkedInAt: '2026-11-24 13:51:04',
      signatureDataUrl: createSampleSignature(1),
      mealPreference: '素食',
    },
    {
      id: 'att-03',
      employeeId: 'A01105',
      name: '林雅婷',
      unit: '都市發展局',
      title: '正工程司',
      checkedIn: true,
      checkedInAt: '2026-11-24 13:54:39',
      signatureDataUrl: createSampleSignature(2),
      mealPreference: '葷食',
    },
    {
      id: 'att-04',
      employeeId: 'A01210',
      name: '黃冠宇',
      unit: '資訊發展局',
      title: '系統分析師',
      checkedIn: false,
      mealPreference: '葷食',
    },
    {
      id: 'att-05',
      employeeId: 'A01316',
      name: '吳佩珊',
      unit: '研究發展考核委員會',
      title: '視察',
      checkedIn: false,
      mealPreference: '素食',
    },
    {
      id: 'att-06',
      employeeId: 'A01402',
      name: '王柏翰',
      unit: '交通運輸局',
      title: '股長',
      checkedIn: false,
      mealPreference: '不需用餐',
    },
    {
      id: 'att-07',
      name: '劉婉柔',
      unit: '環境保護局',
      title: '資訊規劃師',
      checkedIn: false,
    },
    {
      id: 'att-08',
      name: '蔡承恩',
      unit: '主計處',
      title: '專員',
      checkedIn: false,
    },
    {
      id: 'att-09',
      name: '鄭羽彤',
      unit: '法務局',
      title: '法制科科長',
      checkedIn: false,
    },
    {
      id: 'att-10',
      name: '許哲瑋',
      unit: '都市發展局',
      title: '副工程司',
      checkedIn: false,
    },
    {
      id: 'att-11',
      name: '楊舒涵',
      unit: '秘書處',
      title: '科員',
      checkedIn: false,
    },
    {
      id: 'att-12',
      name: '謝宗翰',
      unit: '台灣智慧城市協會',
      title: '專案顧問',
      checkedIn: false,
    },
  ];
}
