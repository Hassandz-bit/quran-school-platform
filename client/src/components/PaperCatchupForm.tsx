import { getSurahByNumber } from "@/lib/memorization";
import { MARKERS, bitPoint, sheetBits, signaturePoint, type PaperSheet } from "@/lib/paper-followup";
import {
  fingerprintBits,
  fingerprintPoint,
  supplementSignature,
  rowY,
  cells,
  type SupplementPage,
} from "@/lib/paper-catchup-scan";

const cols = [45, 255, 375, 465, 657, 840, 912, 1090, 1236, 1306, 1509, 1555];
const headers = [
  "ملاحظات",
  "الأخطاء",
  "التقييم",
  "إلى الآية",
  "من الآية",
  "كامل",
  "المقطع المتبقّي",
  "تاريخ الحصة",
  "حصص",
  "اسم التلميذ",
  "م",
];
const fit = (s: string, w: number, size: number) =>
  s.length * size * 0.61 > w ? { textLength: w, lengthAdjust: "spacingAndGlyphs" } : {};
export default function PaperCatchupForm({
  sheet,
  page,
  total,
  school,
}: {
  sheet: PaperSheet;
  page: SupplementPage;
  total: number;
  school: string;
}) {
  const { rows } = page;
  const teacher = sheet.className + "  ·  " + sheet.teacherName;
  const bits = (values: readonly number[], point: (i: number) => { x: number; y: number }, r: number) =>
    values.map((b, i) => {
      const { x, y } = point(i);
      return <rect key={i} x={x - r} y={y - r} width={2 * r} height={2 * r} fill={b ? "black" : "white"} />;
    });
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1600 1130"
      width="100%"
      role="img"
      aria-label="ملحق كشف المستدرك"
      fontFamily="Tahoma,Arial,sans-serif"
      fill="#122925"
    >
      <rect width="1600" height="1130" fill="#fff" />
      {MARKERS.map(([x, y]) => (
        <rect key={x + "-" + y} x={x - 13} y={y - 13} width={26} height={26} fill="#000" />
      ))}
      {bits(sheetBits(sheet.id), bitPoint, 4)}
      {bits(supplementSignature, signaturePoint, 6)}
      {bits(fingerprintBits(page.fingerprint), fingerprintPoint, 5)}
      <g direction="ltr" fontSize="17">
        <text x="95" y="121">
          {sheet.id}
        </text>
        <text x="95" y="149" fontWeight="bold">
          QuranOS / H1 · {sheet.date} · {sheet.page}/{sheet.total}
        </text>
      </g>
      <g direction="rtl" textAnchor="start">
        <text x="1545" y="50" fontSize="22" {...fit(school, 590, 22)}>
          {school}
        </text>
        <text x="1545" y="96" fontSize="36" fontWeight="bold">
          ملحق استدراك الحفظ
        </text>
        <text x="1545" y="141" fontSize="22" {...fit(teacher, 570, 22)}>
          {teacher}
        </text>
        <text x="875" y="141" fontSize="22" fontWeight="bold">
          الكشف {sheet.page} من {sheet.total} • الملحق {page.page} من {total}
        </text>
      </g>
      <rect x="45" y="164" width="1510" height="66" rx="6" fill="#f1f5f4" stroke="#627c77" />
      <g direction="rtl" fontSize="20">
        <text x="1535" y="189">
          للمقطع الكامل ظلّل مربع «كامل» واترك الآيات فارغة. للجزئي اكتب البداية والنهاية، رقمًا واحدًا في كل خانة
          من اليسار إلى اليمين. اترك السطر فارغًا إن لم يُقيّم.
        </text>
        <text x="1535" y="217">
          اكتب التقييم بالقلم الداكن. 5 ممتاز، 4 جيد، 3 حسن، 2 متوسط، 1 يعيد، × لم يستظهر. اكتب عدد الأخطاء إن
          وُجدت، واترك علامات الزوايا ظاهرة عند التصوير.
        </text>
      </g>
      <rect x="45" y="237" width="1510" height="38" fill="#dae7e4" />
      <g direction="rtl" textAnchor="middle" fontSize="19" fontWeight="bold">
        {headers.map((label, i) => (
          <text key={label} x={(cols[i] + cols[i + 1]) / 2} y="263">
            {label}
          </text>
        ))}
      </g>
      {rows.map((row, i) => {
        const cy = rowY(i),
          name = getSurahByNumber(row.surah).name;
        const number = i + 1;
        return (
          <g key={i} textAnchor="middle" fontSize="20">
            {i % 2 === 1 && <rect x="912" y={cy - 44} width="643" height="89" fill="#eff4f3" />}
            <text x="1532" y={cy + 7}>
              {number}
            </text>
            <text x="1407" y={cy + 7} direction="rtl" fontWeight="bold" {...fit(row.name, 188, 20)}>
              {row.name}
            </text>
            <text x="1271" y={cy + 7}>
              {row.days}
            </text>
            <text x="1163" y={cy + 7} fontSize="18" direction="ltr">
              {row.sourceDate}
            </text>
            <text x="1001" y={cy - 10} direction="rtl" fontWeight="bold" {...fit(name, 165, 20)}>
              {name}
            </text>
            <text x="1001" y={cy + 24} direction="ltr">
              {row.start} – {row.end}
            </text>
            <g fill="white" stroke="#687c77" strokeWidth="1.5">
              <rect x={cells.full - 16} y={cy - 16} width="32" height="32" />
              {[...cells.start, ...cells.end, cells.grade, ...cells.errors].map((x) => (
                <rect key={x} x={x - 25} y={cy - 35} width="50" height="70" rx="4" />
              ))}
            </g>
          </g>
        );
      })}
      <g stroke="#243e39" fill="none" strokeWidth="2">
        {cols.map((x) => (
          <path key={x} d={`M${x} 237 V${275 + rows.length * 89}`} />
        ))}
        {[237, ...Array.from({ length: rows.length + 1 }, (_, i) => 275 + i * 89)].map((y) => (
          <path key={y} d={`M45 ${y} H1555`} />
        ))}
      </g>
      <g fontSize="19" direction="rtl">
        <text x="1545" y="1034">
          عدد الحصص يحسب التواريخ المختلفة، ولو تعددت المقاطع في اليوم نفسه.
        </text>
        <text x="1545" y="1072">
          ترفع هذه الصفحة مع كشف اليوم نفسه. راجع كل مقطع قبل الاعتماد.
        </text>
        <text x="570" y="1056">
          إمضاء المعلم ....................................................
        </text>
      </g>
    </svg>
  );
}
