import { createPortal } from "react-dom";
import { Printer, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/contexts/LocaleContext";
import { formatCurrency } from "@/lib/finance";
import { amountToWords, type OfficialReceipt } from "@/lib/receipts";
import SchoolIdentity from "./SchoolIdentity";

const paymentMethodLabels = {
  ar: {
    cash: "نقدًا",
    bank_transfer: "تحويل بنكي",
    postal: "بريدي",
    cheque: "شيك",
    other: "أخرى",
  },
  en: {
    cash: "Cash",
    bank_transfer: "Bank transfer",
    postal: "Postal",
    cheque: "Cheque",
    other: "Other",
  },
} as const;

const chargeTypeLabels = {
  ar: {
    fee: "رسوم دراسية",
    registration: "رسوم تسجيل",
    materials: "لوازم",
    transport: "نقل",
    other: "أخرى",
  },
  en: {
    fee: "Tuition fee",
    registration: "Registration fee",
    materials: "Materials",
    transport: "Transport",
    other: "Other",
  },
} as const;

export default function OfficialReceiptDialog({
  receipt,
  open,
  onOpenChange,
  branding = null,
}: {
  receipt: OfficialReceipt | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branding?: {
    logoUrl: string | null;
    address: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    websiteUrl: string | null;
  } | null;
}) {
  const { locale, direction } = useLocale();
  if (!receipt) return null;

  const copy =
    locale === "ar"
      ? {
          title: receipt.receiptType === "payment" ? "وصل دفع رسمي" : "وصل تسجيل رسمي",
          print: "طباعة / حفظ PDF",
          number: "رقم الوصل",
          school: "المدرسة",
          branch: "الفرع",
          student: "الطالب",
          guardian: "ولي الأمر",
          enrollment: "تاريخ التسجيل",
          description: "البيان",
          amount: "المبلغ",
          amountWords: "المبلغ بالحروف",
          method: "طريقة الدفع",
          paymentDate: "تاريخ الدفع",
          reference: "المرجع",
          issuedBy: "استلم / أصدر بواسطة",
          issuedAt: "تاريخ الإصدار",
          status: "حالة الوصل",
          issued: "صالح",
          reversed: "معكوس / ملغى محاسبيًا",
          reversedNotice:
            "هذا الوصل مرتبط بدفعة تم عكسها محاسبيًا. يبقى محفوظًا لأغراض التدقيق ولا يُعد إثباتًا لسداد قائم.",
          noAmount: "إثبات تسجيل — دون مبلغ مالي",
          registration: "إثبات تسجيل الطالب بالمدرسة",
          original: "نسخة رسمية من QuranOS",
          noValue: "—",
        }
      : {
          title: receipt.receiptType === "payment" ? "Official Payment Receipt" : "Official Registration Receipt",
          print: "Print / Save PDF",
          number: "Receipt no.",
          school: "School",
          branch: "Branch",
          student: "Student",
          guardian: "Guardian",
          enrollment: "Registration date",
          description: "Description",
          amount: "Amount",
          amountWords: "Amount in words",
          method: "Payment method",
          paymentDate: "Payment date",
          reference: "Reference",
          issuedBy: "Received / issued by",
          issuedAt: "Issued at",
          status: "Receipt status",
          issued: "Valid",
          reversed: "Reversed / accounting void",
          reversedNotice:
            "The payment linked to this receipt was reversed. The receipt is retained for audit purposes and is not proof of an active payment.",
          noAmount: "Registration evidence — no financial amount",
          registration: "Student registration confirmation",
          original: "Official QuranOS copy",
          noValue: "—",
        };

  const dateLocale = locale === "ar" ? "ar-DZ-u-nu-latn" : "en-GB";
  const formatDate = (value: string | null) => {
    if (!value) return copy.noValue;
    const date = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(dateLocale, {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          ...(value.includes("T") ? { hour: "2-digit", minute: "2-digit" } : {}),
        }).format(date);
  };

  const paymentMethod = receipt.paymentMethod
    ? paymentMethodLabels[locale][
        receipt.paymentMethod as keyof (typeof paymentMethodLabels)["ar"]
      ] ?? receipt.paymentMethod
    : copy.noValue;
  const chargeType = receipt.chargeType
    ? chargeTypeLabels[locale][
        receipt.chargeType as keyof (typeof chargeTypeLabels)["ar"]
      ] ?? receipt.chargeType
    : null;
  const description =
    receipt.receiptType === "registration"
      ? copy.registration
      : receipt.description ?? chargeType ?? copy.noValue;
  const contactDetails = [
    branding?.address,
    branding?.contactPhone,
    branding?.contactEmail,
    branding?.websiteUrl,
  ].filter((value): value is string => Boolean(value)).join(" · ");

  const receiptDocument = (
        <article
          className="m-6 rounded-2xl border-2 border-[#0B4738] bg-white p-6 text-[#20352E] print:m-0 print:rounded-none"
          dir={direction}
        >
          <header className="rounded-t-xl border-b-2 border-[#C8A26A] bg-gradient-to-b from-[#F0F7F1] to-white px-3 pb-5 pt-4 text-center print:bg-white">
            <SchoolIdentity name={receipt.schoolName} logoUrl={branding?.logoUrl} size="lg" className="mx-auto max-w-xl justify-center text-start" />
            <p className="mt-1 text-sm text-gray-600">{receipt.branchName}</p>
            {contactDetails && <p className="mt-2 break-all text-xs leading-5 text-gray-500">{contactDetails}</p>}
            <h2 className="mt-4 text-xl font-bold">{copy.title}</h2>
            <p className="mt-1 font-mono text-sm font-bold tracking-wide text-[#9A7137]">
              {receipt.receiptNumber}
            </p>
          </header>

          {receipt.receiptStatus === "reversed" && (
            <section className="my-5 rounded-xl border-2 border-red-300 bg-red-50 p-4 text-center text-sm font-bold leading-6 text-red-800">
              <div className="mb-1 flex items-center justify-center gap-2 text-base">
                <XCircle size={20} />
                {copy.reversed}
              </div>
              {copy.reversedNotice}
            </section>
          )}

          <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-gray-500">{copy.student}</dt><dd className="mt-1 font-bold">{receipt.studentName}</dd></div>
            <div><dt className="text-xs font-semibold text-gray-500">{copy.guardian}</dt><dd className="mt-1 font-semibold">{receipt.guardianName ?? copy.noValue}</dd></div>
            {receipt.receiptType === "registration" && (
              <div><dt className="text-xs font-semibold text-gray-500">{copy.enrollment}</dt><dd className="mt-1 font-semibold">{formatDate(receipt.enrollmentStartDate)}</dd></div>
            )}
            <div><dt className="text-xs font-semibold text-gray-500">{copy.description}</dt><dd className="mt-1 font-semibold">{description}</dd></div>
            {receipt.receiptType === "payment" && (
              <>
                <div><dt className="text-xs font-semibold text-gray-500">{copy.amount}</dt><dd className="mt-1 text-lg font-black text-[#0B4738]">{receipt.amount === null ? copy.noValue : formatCurrency(receipt.amount, receipt.currency)}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs font-semibold text-gray-500">{copy.amountWords}</dt><dd className="mt-1 font-semibold leading-7">{receipt.amount === null ? copy.noValue : amountToWords(receipt.amount, locale, receipt.currency)}</dd></div>
                <div><dt className="text-xs font-semibold text-gray-500">{copy.method}</dt><dd className="mt-1 font-semibold">{paymentMethod}</dd></div>
                <div><dt className="text-xs font-semibold text-gray-500">{copy.paymentDate}</dt><dd className="mt-1 font-semibold">{formatDate(receipt.paymentDate)}</dd></div>
                <div><dt className="text-xs font-semibold text-gray-500">{copy.reference}</dt><dd className="mt-1 font-mono text-sm">{receipt.paymentReference ?? copy.noValue}</dd></div>
              </>
            )}
          </dl>

          {receipt.receiptType === "registration" && (
            <div className="mt-6 rounded-xl bg-[#F7F8F3] p-4 text-center font-semibold text-[#0B4738]">
              {copy.noAmount}
            </div>
          )}

          <footer className="mt-8 grid grid-cols-1 gap-4 border-t border-gray-200 pt-5 text-sm sm:grid-cols-2">
            <div><span className="text-gray-500">{copy.issuedBy}: </span><strong>{receipt.issuerName}</strong></div>
            <div><span className="text-gray-500">{copy.issuedAt}: </span><strong>{formatDate(receipt.issuedAt)}</strong></div>
            <div><span className="text-gray-500">{copy.status}: </span><strong className={receipt.receiptStatus === "reversed" ? "text-red-700" : "text-emerald-700"}>{receipt.receiptStatus === "reversed" ? copy.reversed : copy.issued}</strong></div>
            <div className="text-gray-500 sm:text-end">{copy.original}</div>
          </footer>
        </article>
  );
  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[95vh] max-w-3xl overflow-y-auto bg-white p-0" dir={direction}>
        <DialogHeader className="print:hidden px-6 pt-6">
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.number}: {receipt.receiptNumber}</DialogDescription>
        </DialogHeader>
        {receiptDocument}


        <div className="receipt-no-print flex justify-end gap-3 border-t bg-gray-50 px-6 py-4">
          <Button type="button" onClick={() => window.print()} className="gap-2 bg-[#0B4738] text-white hover:bg-[#08382d]">
            <Printer size={17} />
            {copy.print}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    {open && typeof document !== "undefined" && createPortal(
      <div id="official-receipt-print-root" aria-hidden="true" dir={direction}>
        <style>{`
          #official-receipt-print-root { display: none; }
          @media print {
            @page { size: A4; margin: 12mm; }
            html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; background: white !important; }
            body > *:not(#official-receipt-print-root) { display: none !important; }
            body > #official-receipt-print-root { display: block !important; position: static !important; width: 100% !important; height: auto !important; overflow: visible !important; visibility: visible !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
            #official-receipt-print-root article { width: 100% !important; margin: 0 !important; padding: 8mm !important; height: auto !important; max-height: none !important; overflow: visible !important; box-sizing: border-box; }
            #official-receipt-print-root dl, #official-receipt-print-root footer { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); }
            #official-receipt-print-root dl > div, #official-receipt-print-root footer > div, #official-receipt-print-root header { break-inside: avoid; overflow-wrap: anywhere; }
          }
        `}</style>
        {receiptDocument}
      </div>, document.body
    )}
    </>
  );
}
