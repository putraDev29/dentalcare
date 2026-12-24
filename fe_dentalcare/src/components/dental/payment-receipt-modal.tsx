"use client";

import * as React from "react";
import {
  Printer,
  Share2,
  Copy,
  Check,
  Send,
  Phone,
  User,
  ShieldAlert,
  FileText,
  CheckCircle2,
  ExternalLink,
  Radio,
  Clock,
  Sparkles,
  Receipt,
  X,
  CreditCard,
  QrCode,
  Building2,
  Download,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Invoice, Patient } from "@/types";
import { formatCurrency, formatDate } from "@/lib/formatting";
import { formatWhatsAppPhone } from "./whatsapp-reminder-modal";
import { generateInvoicePdf } from "@/lib/pdf/invoice-pdf";
import { appConfig } from "@/config/app-config";
import { apiClient } from "@/lib/api/client";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { EncounterService } from "@/services";
import { toast } from "sonner";
import { useAuthStore } from "@/features/auth/auth-store";

interface PaymentReceiptModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
}

const RECEIPT_CASHIER_NAME_KEY = "dentalcare_receipt_cashier_name";
const DEFAULT_RECEIPT_CASHIER_NAME = "Risqia";

export function PaymentReceiptModal({
  open,
  onOpenChange,
  invoice,
}: PaymentReceiptModalProps) {
  const currentUser = useAuthStore((s) => s.currentUser);
  const [patientData, setPatientData] = React.useState<Patient | null>(null);
  const [loadingPatient, setLoadingPatient] = React.useState(false);

  // Recipient selection: "patient" | "emergency" | "custom"
  const [recipientType, setRecipientType] = React.useState<"patient" | "emergency" | "custom">("patient");
  const [customPhone, setCustomPhone] = React.useState("");
  const [customNote, setCustomNote] = React.useState("");
  const [isCustomNoteEdited, setIsCustomNoteEdited] = React.useState(false);
  const [receiptCashierName, setReceiptCashierName] = React.useState(DEFAULT_RECEIPT_CASHIER_NAME);
  const [waMessage, setWaMessage] = React.useState("");
  const [isWaMessageEdited, setIsWaMessageEdited] = React.useState(false);
  const [fetchedControlDate, setFetchedControlDate] = React.useState<string | null>(null);

  // Gateway status
  const [gatewayStatus, setGatewayStatus] = React.useState<any>(null);
  const [isGatewaySending, setIsGatewaySending] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  // Active view tab: "receipt" (preview fisik) vs "share" (whatsapp share)
  const [activeView, setActiveView] = React.useState<"receipt" | "share">("receipt");

  // Fetch patient information if not already attached on invoice
  React.useEffect(() => {
    if (open && invoice?.patientId) {
      if (!invoice.patientPhone || !invoice.emergencyContact) {
        setLoadingPatient(true);
        apiClient
          .get<Patient>(`${API_ENDPOINTS.patients}/${invoice.patientId}`)
          .then((res) => {
            if (res) {
              setPatientData(res);
            }
          })
          .catch((err) => {
            console.error("Gagal memuat kontak pasien untuk nota", err);
          })
          .finally(() => {
            setLoadingPatient(false);
          });
      }
    }
  }, [open, invoice?.patientId, invoice?.patientPhone, invoice?.emergencyContact]);

  // Check WA gateway status when modal opens
  React.useEffect(() => {
    if (open) {
      fetch(`${appConfig.apiUrl}/whatsapp/status`)
        .then((res) => res.json())
        .then((data) => setGatewayStatus(data))
        .catch(() => setGatewayStatus({ status: "OFFLINE", connected: false }));
    }
  }, [open]);

  // Fetch encounter nextControlDate if not already attached on invoice
  React.useEffect(() => {
    setFetchedControlDate(null);
    if (open && invoice?.encounterId && !invoice.nextControlDate) {
      EncounterService.getEncounterById(invoice.encounterId)
        .then((enc) => {
          if (enc?.nextControlDate) {
            setFetchedControlDate(enc.nextControlDate);
          }
        })
        .catch(() => {});
    }
  }, [open, invoice?.encounterId, invoice?.nextControlDate]);

  const buildMsgRef = React.useRef<() => string>(() => "");

  // Reset edit states when invoice or modal open state changes
  React.useEffect(() => {
    if (open) {
      setIsWaMessageEdited(false);
      setIsCustomNoteEdited(false);
      setCustomNote(
        invoice?.nextControlDate
          ? `Jadwal kontrol selanjutnya: ${formatDate(invoice.nextControlDate)}`
          : ""
      );
      try {
        const savedCashier = localStorage.getItem(RECEIPT_CASHIER_NAME_KEY);
        setReceiptCashierName(savedCashier !== null ? savedCashier : DEFAULT_RECEIPT_CASHIER_NAME);
      } catch {
        setReceiptCashierName(DEFAULT_RECEIPT_CASHIER_NAME);
      }
    }
  }, [open, invoice?.id, invoice?.nextControlDate]);

  // Pre-fill customNote when fetchedControlDate arrives (unless user already edited it)
  React.useEffect(() => {
    if (open && !isCustomNoteEdited && fetchedControlDate) {
      setCustomNote(`Jadwal kontrol selanjutnya: ${formatDate(fetchedControlDate)}`);
    }
  }, [open, fetchedControlDate, isCustomNoteEdited]);

  // Sync editable WhatsApp message with template unless user manually edited it
  React.useEffect(() => {
    if (open && invoice && !isWaMessageEdited) {
      setWaMessage(buildMsgRef.current());
    }
  }, [open, invoice, customNote, receiptCashierName, patientData, fetchedControlDate, isWaMessageEdited]);

  if (!invoice) return null;

  const resolvedControlDate = invoice.nextControlDate || fetchedControlDate || null;

  // Resolve patient contact numbers
  const patientPhone = invoice.patientPhone || patientData?.phone || "";
  const emergencyContact = invoice.emergencyContact || patientData?.emergencyContact || null;
  const emergencyPhone = emergencyContact?.phone || "";

  // Get active recipient target phone
  const getTargetPhone = (): string => {
    if (recipientType === "patient") return patientPhone;
    if (recipientType === "emergency") return emergencyPhone;
    return customPhone;
  };

  const getRecipientLabel = (): string => {
    if (recipientType === "patient") {
      return `Pasien: ${invoice.patientName}`;
    }
    if (recipientType === "emergency") {
      return `Kontak Darurat: ${emergencyContact?.name || "Keluarga"} (${emergencyContact?.relationship || "Kerabat"})`;
    }
    return `Nomor Kustom: ${customPhone || "Belum diisi"}`;
  };

  // Payment transaction metadata
  const latestTransaction = invoice.transactions && invoice.transactions.length > 0
    ? invoice.transactions[invoice.transactions.length - 1]
    : null;

  const paymentMethodLabel = (() => {
    const method = latestTransaction?.paymentMethod || "cash";
    switch (method) {
      case "qris":
        return "QRIS";
      case "cash":
        return "Tunai (Cash)";
      case "debit_card":
        return "Kartu Debit";
      case "credit_card":
        return "Kartu Kredit";
      case "bank_transfer":
        return "Transfer Bank";
      case "bpjs":
        return "BPJS Kesehatan Dental";
      case "insurance":
        return "Asuransi Swasta";
      default:
        return String(method).toUpperCase();
    }
  })();

  const cashierName =
    receiptCashierName.trim() ||
    latestTransaction?.cashierName ||
    currentUser?.name ||
    "Kasir Dental Care";
  const transactionTime = latestTransaction?.paidAt
    ? new Date(latestTransaction.paidAt).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB"
    : new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) + " WIB";

  // Build the formatted WhatsApp message
  const buildWhatsAppMessage = () => {
    const isPendingDp = (invoice.balanceAmount || 0) > 0;
    const hasDpHistory =
      (invoice.transactions && invoice.transactions.length > 1) ||
      (invoice.dpAmount && invoice.dpAmount > 0);
    const dpVal =
      invoice.dpAmount || (invoice.transactions && invoice.transactions[0]?.amount) || 0;

    const itemsList = invoice.items
      .map(
        (it, idx) =>
          `${idx + 1}. *${it.description}* (x${it.quantity})\n   Rp ${it.totalPrice.toLocaleString("id-ID")}`
      )
      .join("\n");

    const trxNote = (latestTransaction?.notes || "").trim();
    const extraNote = customNote.trim();
    const combinedNote = [trxNote, extraNote].filter(Boolean).join(" | ");
    const notePart = combinedNote
      ? `\n💬 *Catatan:*\n${combinedNote}\n─────────────────────────\n`
      : "";

    const insurancePart =
      invoice.insuranceCoverage > 0
        ? `Tanggungan Asuransi: -Rp ${invoice.insuranceCoverage.toLocaleString("id-ID")}\n`
        : "";
    const discountPart =
      invoice.discount > 0
        ? `Diskon Klinik: -Rp ${invoice.discount.toLocaleString("id-ID")}\n`
        : "";

    const tenderedVal = latestTransaction?.tenderedAmount || invoice.tenderedAmount;
    const changeVal = latestTransaction?.changeAmount ?? invoice.changeAmount;
    const changeText =
      tenderedVal && tenderedVal > 0
        ? `\n*UANG DITERIMA:* Rp ${tenderedVal.toLocaleString("id-ID")} (${paymentMethodLabel})\n*KEMBALIAN:* Rp ${(changeVal || 0).toLocaleString("id-ID")}`
        : "";

    let titleHeader = "🧾 *BUKTI PEMBAYARAN & NOTA KASIR*";
    let paymentSummaryPart = "";

    if (isPendingDp) {
      titleHeader = "🧾 *BUKTI PENERIMAAN UANG MUKA (DP)*";
      paymentSummaryPart = `*TOTAL TAGIHAN:* *Rp ${invoice.totalAmount.toLocaleString("id-ID")}*
*UANG MUKA (DP) DITERIMA:* *Rp ${(invoice.paidAmount || 0).toLocaleString("id-ID")}*
*SISA PELUNASAN:* *Rp ${invoice.balanceAmount.toLocaleString("id-ID")}* ⚠️
_(Sisa tagihan wajib dilunasi saat tindakan/jadwal berikutnya)_${changeText}`;
    } else if (hasDpHistory && dpVal > 0) {
      titleHeader = "🧾 *KUITANSI PELUNASAN RESMI*";
      paymentSummaryPart = `*TOTAL TAGIHAN:* *Rp ${invoice.totalAmount.toLocaleString("id-ID")}*
Uang Muka (DP) Sebelumnya: Rp ${dpVal.toLocaleString("id-ID")}
*PELUNASAN SISA:* *Rp ${(invoice.totalAmount - dpVal).toLocaleString("id-ID")}*
*SISA TAGIHAN:* *Rp 0 (LUNAS)* ✅${changeText}`;
    } else {
      paymentSummaryPart = `*TOTAL BIAYA:* *Rp ${invoice.totalAmount.toLocaleString("id-ID")}*
*DIBAYAR:* *Rp ${(invoice.paidAmount || invoice.totalAmount).toLocaleString("id-ID")}*
*SISA TAGIHAN:* *Rp 0 (LUNAS)* ✅${changeText}`;
    }

    return `${titleHeader}
*OKAY DENTAL THERAPIST*
Ds. Krajan II RT.08 RW.02 67276 | Telp/WA: 083856480982
─────────────────────────
📄 *No. Invoice:* ${invoice.invoiceNumber}
📅 *Tanggal:* ${formatDate(invoice.invoiceDate)}
⏰ *Waktu:* ${transactionTime}
👨‍💼 *Kasir:* ${cashierName}
💳 *Metode:* ${paymentMethodLabel}

👤 *Data Pasien:*
• Nama: *${invoice.patientName}*
• No. RM: *${invoice.patientMrn}*
• No. HP/WA: ${patientPhone || "-"}

📋 *Rincian Layanan & Tindakan Gigi:*
${itemsList}

─────────────────────────
Subtotal Layanan: Rp ${invoice.subtotal.toLocaleString("id-ID")}
${insurancePart}${discountPart}${paymentSummaryPart}
─────────────────────────${notePart}
Terima kasih telah mempercayakan perawatan kesehatan gigi Anda kepada *OKAY Dental Therapist*.
Semoga lekas sembuh dan senyum sehat selalu! 🙏🦷

_Simpan pesan ini sebagai bukti pembayaran dan transaksi kasir yang sah._`;
  };
  buildMsgRef.current = buildWhatsAppMessage;

  const receiptNote = [
    (latestTransaction?.notes || "").trim(),
    customNote.trim(),
  ]
    .filter(Boolean)
    .join(" | ");

  // 1. Direct Click-to-Chat (wa.me) dengan unduhan PDF otomatis
  const handleSendViaWhatsAppWeb = () => {
    const rawPhone = getTargetPhone();
    if (!rawPhone) {
      toast.error("Nomor tujuan WhatsApp belum tersedia atau belum diisi!");
      return;
    }
    const clean = formatWhatsAppPhone(rawPhone);
    if (!clean || clean.length < 10) {
      toast.error("Nomor WhatsApp tidak valid. Pastikan minimal 10 digit.");
      return;
    }

    try {
      // Otomatis unduh PDF invoice agar staf bisa langsung attach ke chat WhatsApp Web
      const pdf = generateInvoicePdf(invoice, {
        cashierName,
        paymentMethod: paymentMethodLabel,
        clinicName: "OKAY DENTAL THERAPIST",
        notes: receiptNote,
        nextControlDate: resolvedControlDate,
      });
      pdf.download();
    } catch (e) {}

    const msg = encodeURIComponent(waMessage || buildWhatsAppMessage());
    const url = `https://wa.me/${clean}?text=${msg}`;
    window.open(url, "_blank", "noopener,noreferrer");
    toast.success(`Berkas PDF diunduh & WhatsApp terbuka untuk dikirim ke ${getRecipientLabel()}!`);
  };

  // 2. Direct Gateway Send via WPPConnect API (Mengirim Berkas PDF Invoice)
  const handleSendViaGateway = async () => {
    const rawPhone = getTargetPhone();
    if (!rawPhone) {
      toast.error("Nomor tujuan WhatsApp belum tersedia!");
      return;
    }
    const clean = formatWhatsAppPhone(rawPhone);
    if (!clean || clean.length < 10) {
      toast.error("Nomor WhatsApp tidak valid!");
      return;
    }

    setIsGatewaySending(true);
    try {
      // 1. Generate PDF file as base64
      const pdf = generateInvoicePdf(invoice, {
        cashierName,
        paymentMethod: paymentMethodLabel,
        clinicName: "OKAY DENTAL THERAPIST",
        notes: receiptNote,
        nextControlDate: resolvedControlDate,
      });
      const pdfBase64 = pdf.getBase64();

      const caption = waMessage.trim() || `Halo Kak *${invoice.patientName}*,\n\nTerlampir berkas *PDF Bukti Pembayaran (Invoice)* resmi dari *OKAY Dental Therapist* untuk transaksi No. *${invoice.invoiceNumber}* sebesar *${formatCurrency(invoice.totalAmount)}* (LUNAS).\n\nTerima kasih atas kepercayaannya. Semoga lekas sembuh & senyum sehat selalu! 🙏🦷`;

      // 2. Kirim berkas PDF via endpoint /whatsapp/send-file
      const res = await fetch(`${appConfig.apiUrl}/whatsapp/send-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: clean,
          file: pdfBase64,
          filename: `Nota_${invoice.invoiceNumber}.pdf`,
          caption: caption,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success !== false) {
        toast.success(`Berkas PDF Nota berhasil dikirim via WA Gateway ke ${getRecipientLabel()}!`);
      } else {
        toast.warning(
          data.message || "Gateway offline atau tidak tersambung. Mengalihkan ke WhatsApp Web..."
        );
        handleSendViaWhatsAppWeb();
      }
    } catch {
      toast.info("Koneksi gateway tidak tersedia, mengalihkan ke WhatsApp Web...");
      handleSendViaWhatsAppWeb();
    } finally {
      setIsGatewaySending(false);
    }
  };

  // 3. Copy Nota Text to Clipboard
  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(waMessage || buildWhatsAppMessage());
      setCopied(true);
      toast.success("Teks nota pembayaran berhasil disalin ke clipboard!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Gagal menyalin teks ke clipboard.");
    }
  };

  // 4. Unduh Berkas PDF Nota Kasir
  const handleDownloadPdf = () => {
    try {
      const pdf = generateInvoicePdf(invoice, {
        cashierName,
        paymentMethod: paymentMethodLabel,
        clinicName: "OKAY DENTAL THERAPIST",
        notes: receiptNote,
        nextControlDate: resolvedControlDate,
      });
      pdf.download();
      toast.success("Berkas PDF Nota pembayaran berhasil diunduh!");
    } catch (err: any) {
      toast.error("Gagal membuat berkas PDF: " + err.message);
    }
  };

  // 5. Print Receipt ke Thermal Printer
  const handlePrint = () => {
    window.print();
  };

  const isGatewayConnected = !!(gatewayStatus?.connected || gatewayStatus?.status === "CONNECTED");

  return (
    <>
      {/* Hidden Global Print Stylesheet for thermal 58mm printer */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #printable-thermal-receipt,
          #printable-thermal-receipt * {
            visibility: visible !important;
          }
          #printable-thermal-receipt {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 48mm !important;
            max-width: 48mm !important;
            margin: 0 !important;
            padding: 2mm 1mm !important;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
            border: none !important;
            font-family: "Courier New", Courier, monospace !important;
            font-size: 9px !important;
            line-height: 1.25 !important;
            display: block !important;
          }
          @page {
            size: 58mm auto;
            margin: 0;
          }
        }
      `}</style>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-3rem)]">
          {/* Modal Header */}
          <div className="flex flex-wrap items-center justify-between border-b border-slate-100 bg-gradient-to-r from-teal-50/90 via-sky-50/60 to-white px-5 py-4 dark:border-slate-800 dark:from-teal-950/40 dark:via-sky-950/20 dark:bg-slate-900 shrink-0">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Bukti Pembayaran &amp; Nota Kasir
                  </h3>
                  <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    LUNAS
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No. Invoice: <strong className="font-mono text-teal-700 dark:text-teal-400">{invoice.invoiceNumber}</strong> • Pasien: <strong>{invoice.patientName}</strong> ({invoice.patientMrn})
                </p>
              </div>
            </div>

            {/* Quick Mode Toggle */}
            <div className="flex items-center gap-1.5 rounded-xl bg-white/80 p-1 border border-teal-200/60 shadow-2xs dark:bg-slate-800 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setActiveView("receipt")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  activeView === "receipt"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-teal-700 dark:text-slate-400"
                }`}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Pratinjau Nota Fisik</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView("share")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  activeView === "share"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-emerald-700 dark:text-slate-400"
                }`}
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Share WhatsApp</span>
              </button>
            </div>
          </div>

          {/* Modal Body */}
          <div className="p-4 sm:p-5 overflow-y-auto flex-1 min-h-0 space-y-5">
            {activeView === "receipt" ? (
              /* ================= VIEW 1: PRATINJAU NOTA FISIK / CETAK ================= */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs gap-2">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <Printer className="h-4 w-4 text-teal-600" />
                    <span>
                      Format nota dioptimalkan untuk <strong>Printer Kasir Thermal 58 mm</strong> &amp; Ekspor PDF.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={handleDownloadPdf}
                      variant="outline"
                      className="h-8 text-xs border-sky-300 text-sky-700 hover:bg-sky-50 gap-1.5 font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Unduh PDF Nota</span>
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => setActiveView("share")}
                      variant="outline"
                      className="h-8 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50 gap-1.5 font-semibold"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Kirim PDF ke WhatsApp</span>
                    </Button>
                    <Button
                      size="sm"
                      onClick={handlePrint}
                      className="h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white gap-1.5 shadow-xs font-semibold"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak Nota 58mm</span>
                    </Button>
                  </div>
                </div>

                {/* Cashier Name & Optional Custom Note for Receipt & PDF */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nama Kasir di Nota:
                    </label>
                    <Input
                      value={receiptCashierName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReceiptCashierName(val);
                        try {
                          localStorage.setItem(RECEIPT_CASHIER_NAME_KEY, val);
                        } catch {}
                      }}
                      placeholder={latestTransaction?.cashierName || currentUser?.name || "Kasir Dental Care"}
                      className="text-xs h-8"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Catatan pada Nota (Opsional):
                    </label>
                    <Input
                      value={customNote}
                      onChange={(e) => {
                        setIsCustomNoteEdited(true);
                        setCustomNote(e.target.value);
                      }}
                      placeholder="Contoh: Jadwal kontrol lepas jahitan tanggal 21 Oktober 2026..."
                      className="text-xs h-8"
                    />
                  </div>
                </div>

                {/* Printable Receipt Card - Optimized for 58mm Thermal Printer */}
                <div className="flex justify-center">
                  <div
                    id="printable-thermal-receipt"
                    className="w-full max-w-[320px] bg-white border border-slate-300 rounded-xl p-4 shadow-sm text-slate-900 space-y-3 font-mono text-[11px] leading-snug dark:bg-slate-950 dark:text-slate-100 dark:border-slate-800"
                  >
                    {/* Clinic Branding Header */}
                    <div className="text-center pb-2 border-b border-dashed border-slate-400 dark:border-slate-700 space-y-0.5">
                      <div className="flex items-center justify-center gap-1.5 font-black text-sm uppercase tracking-tight text-slate-900 dark:text-white">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-icon-light.png" alt="" className="h-4 w-4 inline shrink-0 object-contain" />
                        <span>OKAY DENTAL THERAPIST</span>
                      </div>
                      <p className="text-[9.5px] text-slate-600 font-medium">
                        Ds. Krajan II RT.08 RW.02 67276
                      </p>
                      <p className="text-[9.5px] text-slate-500">
                        Telp: 083856480982
                      </p>
                    </div>

                    {/* Receipt Status & Metadata */}
                    <div className="space-y-1 text-[10.5px] py-1 border-b border-dashed border-slate-400 dark:border-slate-700">
                      <div className="flex justify-between items-center font-bold">
                        <span>
                          {invoice.balanceAmount > 0
                            ? "BUKTI PENERIMAAN UANG MUKA (DP)"
                            : (invoice.transactions && invoice.transactions.length > 1) || (invoice.dpAmount && invoice.dpAmount > 0)
                            ? "KUITANSI PELUNASAN RESMI"
                            : "BUKTI TRANSAKSI KASIR"}
                        </span>
                        {invoice.balanceAmount > 0 ? (
                          <span className="text-[10px] font-black border border-sky-600 text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded dark:bg-sky-950 dark:text-sky-300">
                            DP TERBAYAR
                          </span>
                        ) : (
                          <span className="text-[10px] font-black border border-emerald-600 text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded dark:bg-emerald-950 dark:text-emerald-300">
                            LUNAS
                          </span>
                        )}
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>No. Nota:</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {invoice.invoiceNumber}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Tgl &amp; Waktu:</span>
                        <span>{formatDate(invoice.invoiceDate)}, {transactionTime}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Kasir:</span>
                        <span>{cashierName}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Pasien:</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[170px]">
                          {invoice.patientName}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>No. RM:</span>
                        <span className="font-bold text-sky-700 dark:text-sky-400">
                          {invoice.patientMrn}
                        </span>
                      </div>
                      {patientPhone && (
                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>No. HP:</span>
                          <span>{patientPhone}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Metode Bayar:</span>
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          {paymentMethodLabel}
                        </span>
                      </div>
                    </div>

                    {/* Itemized Table (2-Row Layout for 58mm Thermal Printers) */}
                    <div className="py-1 border-b border-dashed border-slate-400 dark:border-slate-700 space-y-1.5">
                      <div className="flex justify-between text-[10px] font-bold text-slate-700 dark:text-slate-300 pb-0.5 border-b border-slate-200 dark:border-slate-800">
                        <span>LAYANAN / TINDAKAN</span>
                        <span>SUBTOTAL</span>
                      </div>
                      {invoice.items.map((it, idx) => (
                        <div key={idx} className="text-[10px] space-y-0.5">
                          <div className="font-semibold text-slate-900 dark:text-white break-words leading-tight">
                            {idx + 1}. {it.description}
                          </div>
                          <div className="flex justify-between text-slate-600 dark:text-slate-400 pl-3">
                            <span>{it.quantity} x {formatCurrency(it.unitPrice)}</span>
                            <span className="font-bold text-slate-900 dark:text-white font-mono">
                              {formatCurrency(it.totalPrice)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Financial Summary */}
                    <div className="space-y-1 text-[10.5px] py-1 border-b border-dashed border-slate-400 dark:border-slate-700">
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Subtotal:</span>
                        <span className="font-mono">{formatCurrency(invoice.subtotal)}</span>
                      </div>
                      {invoice.insuranceCoverage > 0 && (
                        <div className="flex justify-between text-teal-700 dark:text-teal-400">
                          <span>Asuransi/BPJS:</span>
                          <span className="font-mono">- {formatCurrency(invoice.insuranceCoverage)}</span>
                        </div>
                      )}
                      <div className={`flex justify-between ${invoice.discount > 0 ? "text-emerald-600" : "text-slate-500"}`}>
                        <span>Diskon Klinik:</span>
                        <span className="font-mono">
                          {invoice.discount > 0 ? `- ${formatCurrency(invoice.discount)}` : "Rp 0"}
                        </span>
                      </div>
                      <div className="flex justify-between font-black text-xs pt-1 border-t border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white">
                        <span>TOTAL TAGIHAN:</span>
                        <span className="font-mono text-sky-700 dark:text-sky-400">
                          {formatCurrency(invoice.totalAmount)}
                        </span>
                      </div>
                      {invoice.balanceAmount > 0 ? (
                        <>
                          <div className="flex justify-between text-sky-700 dark:text-sky-400 font-bold">
                            <span>Uang Muka (DP) Diterima:</span>
                            <span className="font-mono">
                              {formatCurrency(invoice.paidAmount)}
                            </span>
                          </div>
                          <div className="flex justify-between text-rose-600 font-bold">
                            <span>Sisa Pelunasan:</span>
                            <span className="font-mono">{formatCurrency(invoice.balanceAmount)} (BELUM LUNAS)</span>
                          </div>
                        </>
                      ) : (
                        <>
                          {((invoice.transactions && invoice.transactions.length > 1) || (invoice.dpAmount && invoice.dpAmount > 0)) && (
                            <>
                              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                <span>DP Sebelumnya:</span>
                                <span className="font-mono">
                                  {formatCurrency(invoice.dpAmount || (invoice.transactions && invoice.transactions[0]?.amount) || 0)}
                                </span>
                              </div>
                              <div className="flex justify-between text-emerald-600 font-semibold">
                                <span>Pelunasan Sisa:</span>
                                <span className="font-mono">
                                  {formatCurrency(invoice.totalAmount - (invoice.dpAmount || (invoice.transactions && invoice.transactions[0]?.amount) || 0))}
                                </span>
                              </div>
                            </>
                          )}
                          <div className="flex justify-between text-slate-700 dark:text-slate-300">
                            <span>Total Diterima:</span>
                            <span className="font-mono font-bold">
                              {formatCurrency(invoice.paidAmount || invoice.totalAmount)}
                            </span>
                          </div>
                          <div className="flex justify-between text-emerald-600 font-bold">
                            <span>Sisa Tagihan:</span>
                            <span className="font-mono">Rp 0 (LUNAS)</span>
                          </div>
                        </>
                      )}

                      {/* Cash Tendered & Change Row */}
                      {(() => {
                        const tVal = latestTransaction?.tenderedAmount || invoice.tenderedAmount;
                        const cVal = latestTransaction?.changeAmount ?? invoice.changeAmount;
                        if (!tVal || tVal <= 0) return null;
                        return (
                          <div className="pt-1 mt-1 border-t border-dashed border-slate-300 dark:border-slate-700 space-y-0.5">
                            <div className="flex justify-between text-slate-700 dark:text-slate-300 font-medium">
                              <span>Uang Diterima:</span>
                              <span className="font-mono font-bold">{formatCurrency(tVal)}</span>
                            </div>
                            <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                              <span>Kembalian:</span>
                              <span className="font-mono">{formatCurrency(cVal || 0)}</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Notes on Thermal Receipt */}
                    {receiptNote && (
                      <div className="py-1.5 border-b border-dashed border-slate-400 dark:border-slate-700 text-[10px] space-y-0.5">
                        <div className="font-bold text-slate-700 dark:text-slate-300">
                          Catatan:
                        </div>
                        <div className="text-slate-800 dark:text-slate-200 break-words whitespace-pre-wrap">
                          {receiptNote}
                        </div>
                      </div>
                    )}

                    {/* Footer / Thank you */}
                    <div className="text-center pt-2 space-y-0.5 text-[9.5px] text-slate-500">
                      <p className="font-bold text-slate-800 dark:text-slate-200">
                        Terima kasih atas kunjungan Anda!
                      </p>
                      <p>
                        Semoga senyum sehat selalu menyertai Anda. 🙏🦷
                      </p>
                      <p className="text-[8.5px] text-slate-400 pt-1 font-mono">
                        === Simpan nota ini sebagai bukti sah ===
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* ================= VIEW 2: SHARE KE WHATSAPP ================= */
              <div className="space-y-4">
                {/* Recipient Selection Header */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Share2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                      <span className="font-bold text-emerald-950 dark:text-emerald-200 text-sm">
                        Kirim Nota Pembayaran ke Nomor WhatsApp
                      </span>
                    </div>
                    {isGatewayConnected ? (
                      <span className="rounded-full bg-emerald-200/70 border border-emerald-400 px-2 py-0.5 text-[10px] font-bold text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200 flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                        WA Gateway Terhubung
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 border border-slate-300 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        Direct Click-to-Chat (wa.me)
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1">
                    Pilih tujuan pengiriman bukti transaksi: dapat dikirim langsung ke <strong>Nomor Pasien</strong> atau ke <strong>Nomor Kontak Darurat (Keluarga/Penjamin)</strong> yang terdaftar.
                  </p>
                </div>

                {/* Recipient Options Radio Grid */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Pilih Nomor Tujuan Pengiriman:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* Option 1: Nomor Pasien */}
                    <div
                      onClick={() => setRecipientType("patient")}
                      className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                        recipientType === "patient"
                          ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500 dark:bg-emerald-950/40"
                          : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                          <User className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Nomor Pasien</span>
                        </div>
                        <input
                          type="radio"
                          name="recipientType"
                          checked={recipientType === "patient"}
                          onChange={() => setRecipientType("patient")}
                          className="accent-emerald-600"
                        />
                      </div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {invoice.patientName}
                      </p>
                      <p className="font-mono text-slate-500 mt-0.5">
                        {patientPhone || "(Belum terdaftar)"}
                      </p>
                    </div>

                    {/* Option 2: Nomor Kontak Darurat */}
                    <div
                      onClick={() => {
                        if (emergencyPhone) {
                          setRecipientType("emergency");
                        } else {
                          toast.info("Pasien ini belum memiliki nomor kontak darurat terdaftar.");
                        }
                      }}
                      className={`p-3 rounded-xl border text-xs transition-all ${
                        !emergencyPhone
                          ? "opacity-60 bg-slate-50 border-slate-200 cursor-not-allowed dark:bg-slate-900/50 dark:border-slate-800"
                          : recipientType === "emergency"
                          ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500 cursor-pointer dark:bg-emerald-950/40"
                          : "border-slate-200 hover:bg-slate-50 cursor-pointer dark:border-slate-800 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                          <span>Kontak Darurat</span>
                        </div>
                        <input
                          type="radio"
                          name="recipientType"
                          disabled={!emergencyPhone}
                          checked={recipientType === "emergency"}
                          onChange={() => setRecipientType("emergency")}
                          className="accent-emerald-600"
                        />
                      </div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {emergencyContact?.name || "Keluarga/Penjamin"}
                        {emergencyContact?.relationship ? ` (${emergencyContact.relationship})` : ""}
                      </p>
                      <p className="font-mono text-slate-500 mt-0.5">
                        {emergencyPhone || "(Tidak ada no. darurat)"}
                      </p>
                    </div>

                    {/* Option 3: Nomor Kustom */}
                    <div
                      onClick={() => setRecipientType("custom")}
                      className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                        recipientType === "custom"
                          ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500 dark:bg-emerald-950/40"
                          : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                          <Phone className="h-3.5 w-3.5 text-teal-600" />
                          <span>Nomor Lain (Kustom)</span>
                        </div>
                        <input
                          type="radio"
                          name="recipientType"
                          checked={recipientType === "custom"}
                          onChange={() => setRecipientType("custom")}
                          className="accent-emerald-600"
                        />
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">
                        Ketik nomor WhatsApp lain
                      </p>
                      <p className="font-mono text-slate-500 mt-0.5">
                        {customPhone || "08xxxxxxxxxx"}
                      </p>
                    </div>
                  </div>

                  {recipientType === "custom" && (
                    <div className="pt-1">
                      <Input
                        value={customPhone}
                        onChange={(e) => setCustomPhone(e.target.value)}
                        placeholder="Masukkan nomor WhatsApp tujuan (contoh: 081234567890)..."
                        className="text-xs h-9 font-mono"
                      />
                    </div>
                  )}
                </div>

                {/* Optional Custom Note */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tambahkan Catatan Tambahan (Opsional):
                  </label>
                  <Input
                    value={customNote}
                    onChange={(e) => {
                      setIsCustomNoteEdited(true);
                      setCustomNote(e.target.value);
                    }}
                    placeholder="Contoh: Jadwal kontrol lepas jahitan tanggal 21 Oktober 2026..."
                    className="text-xs h-8"
                  />
                </div>

                {/* Live Editable Message Preview */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-teal-600" />
                      <span>Pesan WhatsApp (Bisa Diedit):</span>
                    </label>
                    <div className="flex items-center gap-2">
                      {isWaMessageEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsWaMessageEdited(false);
                            setWaMessage(buildWhatsAppMessage());
                          }}
                          className="text-[11px] font-semibold text-teal-700 hover:underline dark:text-teal-400"
                        >
                          Reset ke Template
                        </button>
                      )}
                      <span className="text-[11px] text-slate-500 font-mono">
                        Tujuan: <strong>{getTargetPhone() || "Belum dipilih"}</strong>
                      </span>
                    </div>
                  </div>
                  <textarea
                    value={waMessage}
                    onChange={(e) => {
                      setIsWaMessageEdited(true);
                      setWaMessage(e.target.value);
                    }}
                    rows={11}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-900/60 font-mono text-xs text-slate-800 dark:text-slate-200 leading-relaxed shadow-inner focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Action Buttons for Sharing */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleCopyText}
                      className="h-8 text-xs gap-1.5 text-slate-700 border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? "Tersalin!" : "Salin Pesan Nota"}</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    {isGatewayConnected && (
                      <Button
                        size="sm"
                        onClick={handleSendViaGateway}
                        isLoading={isGatewaySending}
                        className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 font-semibold shadow-xs"
                        title="Kirim otomatis dari nomor WhatsApp resmi klinik"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Kirim via WA Gateway Klinik</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={handleSendViaWhatsAppWeb}
                      className="h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white gap-1.5 font-semibold shadow-xs"
                      title="Buka WhatsApp Web atau WhatsApp Desktop dengan pesan nota yang siap dikirim"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Buka Chat WhatsApp (wa.me)</span>
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900 shrink-0">
            <span className="text-[11px] text-slate-500">
              Dental Care Clinic Kasir &amp; Billing Module
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="text-xs h-8"
              >
                Tutup
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
