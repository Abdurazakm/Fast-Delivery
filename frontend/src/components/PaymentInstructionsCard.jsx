import { useState, useRef, useEffect, useId } from "react";
import { FiCheck, FiCopy } from "react-icons/fi";
import {
  Banknote,
  Coins,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Eye,
  RefreshCw,
  FileText,
  X,
  ExternalLink,
} from "lucide-react";
import API, { BACKEND_URL } from "../api";
import "../receipt.css";
import { scanReceiptImage, warmReceiptScanner } from "../utils/receiptOcr";

// A receipt may show up to 50 Birr more than is due (a tip, or a transfer fee
// included in the amount shown). The server applies the same limit.
const MAX_RECEIPT_EXTRA_CENTS = 5000;

const PAYMENT_METHODS = [
  {
    key: "cbe",
    label: "CBE Bank",
    badge: "Account No.",
    accountNumber: "1000528463243",
    accountName: "Abdurazak Mohammed",
  },
  {
    key: "telebirr_cbebirr",
    label: "Telebirr / CBEBirr",
    badge: "Phone Number",
    accountNumber: "0954724664",
    accountName: "Abdurazak Mohammed",
  },
];

export default function PaymentInstructionsCard({
  order,
  amount,
  trackingCode: propTrackingCode,
  onCopy,
  onOrderUpdated,
}) {
  const currentTrackingCode = order?.trackingCode || propTrackingCode;
  const currentTotal = Number(order?.total ?? amount ?? 0);
  const paymentStatus = order?.paymentStatus || "unpaid";
  const paymentMethod = order?.paymentMethod || "online";
  const isCod = paymentMethod === "cod";

  const [copiedKey, setCopiedKey] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStage, setScanStage] = useState("initial");
  const [isUploading, setIsUploading] = useState(false);
  const [showReuploadForm, setShowReuploadForm] = useState(false);
  const [fullImageModal, setFullImageModal] = useState(null);

  // Form fields parsed from OCR or manually entered
  const [refInput, setRefInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [ocrWarning, setOcrWarning] = useState(null);
  const [ocrRawText, setOcrRawText] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const fileInputRef = useRef(null);
  const receiptInputId = useId();
  const scanController = useRef(null);
  const manualEdits = useRef({ reference: false, amount: false });
  const canUpload =
    !isCod &&
    (paymentStatus === "unpaid" ||
      paymentStatus === "rejected" ||
      paymentStatus === "partially_paid" ||
      showReuploadForm);

  useEffect(() => {
    if (canUpload) {
      // Initialize while the customer reads payment instructions or transfers money.
      void warmReceiptScanner().catch(() => {});
    }
  }, [canUpload]);

  useEffect(
    () => () => {
      scanController.current?.abort();
      scanController.current = null;
    },
    [currentTrackingCode],
  );

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const stopScan = () => {
    scanController.current?.abort();
    scanController.current = null;
    setIsScanning(false);
  };

  const handleCopy = async (method) => {
    try {
      await navigator.clipboard.writeText(method.accountNumber);
      setCopiedKey(method.key);
      if (onCopy) {
        onCopy(`${method.label} account number copied`);
      }
      setTimeout(() => setCopiedKey(""), 1200);
    } catch {
      if (onCopy) {
        onCopy("Could not copy account number. Please copy it manually.");
      }
    }
  };

  const copyText = async (value, successMsg) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (onCopy) onCopy(successMsg);
    } catch {
      if (onCopy) onCopy("Failed to copy text.");
    }
  };

  // Image selection & client-side OCR scan
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || isUploading) return;
    scanController.current?.abort();
    const controller = new AbortController();
    scanController.current = controller;
    manualEdits.current = { reference: false, amount: false };
    setScanProgress(0);
    setScanStage("initial");

    setErrorMessage("");
    setSuccessMessage("");
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));

    // Reset detected fields
    setRefInput("");
    setAmountInput("");
    setOcrWarning(null);
    setOcrRawText("");

    // Start OCR scanning
    setIsScanning(true);
    try {
      const ocrResult = await scanReceiptImage(
        file,
        (progress) => {
          if (scanController.current === controller) setScanProgress(progress);
        },
        {
          signal: controller.signal,
          onStage: (stage) => {
            if (scanController.current === controller) {
              setScanStage(stage);
              setScanProgress(0);
            }
          },
        },
      );
      if (controller.signal.aborted || scanController.current !== controller)
        return;
      if (ocrResult.success) {
        if (ocrResult.reference && !manualEdits.current.reference) {
          setRefInput(ocrResult.reference);
        }
        if (ocrResult.amount && !manualEdits.current.amount) {
          setAmountInput(String(ocrResult.amount));
        }
        setOcrWarning(
          [
            ocrResult.reviewWarning,
            ocrResult.dateWarning ||
              (ocrResult.isOldDate
                ? "Receipt date appears to be from a previous day."
                : null),
          ]
            .filter(Boolean)
            .join(" ") || null,
        );
        setOcrRawText(ocrResult.rawText || "");
        if (
          !ocrResult.reference &&
          !ocrResult.amount &&
          !ocrResult.reviewWarning
        ) {
          setOcrWarning(
            "Could not read the payment details. Enter the amount shown on your receipt before submitting.",
          );
        }
      } else {
        setOcrWarning(
          "Automatic reading is unavailable. Enter the amount shown on your receipt before submitting.",
        );
      }
    } catch (err) {
      console.warn("OCR recognition error:", err);
    } finally {
      if (scanController.current === controller) {
        scanController.current = null;
        setIsScanning(false);
      }
    }
  };

  const handleClearSelectedFile = () => {
    stopScan();
    manualEdits.current = { reference: false, amount: false };
    setSelectedFile(null);
    setPreviewUrl(null);
    setRefInput("");
    setAmountInput("");
    setOcrWarning(null);
    setOcrRawText("");
    setErrorMessage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Submit proof to backend
  const handleSubmitProof = async (e) => {
    e.preventDefault();
    if (isUploading) return;
    if (!selectedFile && !refInput.trim()) {
      setErrorMessage(
        "Please select a receipt screenshot or enter a transaction reference.",
      );
      return;
    }

    if (!amountAccepted) {
      setErrorMessage(amountValidationMessage);
      return;
    }

    // Manual entry can complete the amount check while OCR is still running.
    stopScan();
    setIsUploading(true);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const formData = new FormData();
      if (selectedFile) {
        formData.append("receiptImage", selectedFile);
      }
      if (refInput.trim()) {
        formData.append("transactionRef", refInput.trim());
      }
      if (amountInput && !isNaN(Number(amountInput))) {
        formData.append("amountPaid", Number(amountInput));
      }
      // Do not let server-side OCR fallback restore a field the customer edited
      // or deliberately cleared. The visible fields and original proof suffice.
      if (
        ocrRawText &&
        !manualEdits.current.reference &&
        !manualEdits.current.amount
      ) {
        formData.append("ocrRawText", ocrRawText);
      }

      const res = await API.post(
        `/orders/track/${encodeURIComponent(currentTrackingCode)}/payment-proof`,
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        },
      );

      setSuccessMessage("Receipt submitted! Verification is in progress.");
      setShowReuploadForm(false);
      handleClearSelectedFile();

      if (onOrderUpdated && res.data?.order) {
        onOrderUpdated(res.data.order);
        requestAnimationFrame(() => {
          const nextStep = document.getElementById("order-next-step");
          nextStep?.focus({ preventScroll: true });
          nextStep?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      }
    } catch (err) {
      console.error("Failed to upload payment proof:", err);
      setErrorMessage(
        err.response?.data?.message ||
          "Failed to upload receipt. Please check your connection or contact support.",
      );
    } finally {
      setIsUploading(false);
    }
  };

  // Helper to build full receipt image URL
  const getProofImageUrl = (path) => {
    if (!path) return null;
    if (path.startsWith("http://") || path.startsWith("https://")) return path;
    return `${BACKEND_URL}${path}`;
  };

  // --- COD VIEW ---
  if (isCod) {
    return (
      <div
        id="payment-card"
        className="mt-4 scroll-mt-20 overflow-hidden rounded-2xl border-2 border-emerald-300 bg-linear-to-br from-emerald-50 via-white to-teal-50 shadow-md transition-all duration-500"
      >
        <div className="bg-emerald-600 px-4 py-3 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Banknote className="w-5 h-5" />
            <p className="text-xs font-black uppercase tracking-wider">
              Cash on Delivery (COD)
            </p>
          </div>
          <span className="text-[11px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full backdrop-blur-xs">
            Pay at Dorm
          </span>
        </div>

        <div className="p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 text-gray-800">
          <div className="flex items-center justify-between gap-2 p-3 sm:p-3.5 rounded-xl border border-emerald-200 bg-emerald-100/70 text-emerald-950">
            <div>
              <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                Amount to Pay
              </p>
              <p className="mt-0.5 text-xl sm:text-2xl font-black text-emerald-950">
                {currentTotal.toFixed(2)} Birr
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] sm:text-xs font-black shadow-xs shrink-0">
              <Banknote className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              Pay on Delivery
            </span>
          </div>

          <p className="text-xs text-emerald-900 font-medium px-1 leading-relaxed">
            Please have <strong>{currentTotal.toFixed(0)} Birr</strong> cash
            ready when your runner arrives at{" "}
            {order?.location || "your dorm room"}.
          </p>
        </div>
      </div>
    );
  }

  // --- ONLINE PAYMENT VIEW (Telebirr / CBE) ---
  const numericAmountInput = Number(amountInput);
  const remainingDue =
    paymentStatus === "partially_paid"
      ? Math.max(0, currentTotal - (Number(order?.amountPaid) || 0))
      : currentTotal;
  const targetRequiredAmount = remainingDue;
  const receiptCents = Math.round(numericAmountInput * 100);
  const requiredCents = Math.round(targetRequiredAmount * 100);
  const hasValidAmount = amountInput.trim() !== "" &&
    Number.isFinite(numericAmountInput) && numericAmountInput > 0 &&
    Number.isSafeInteger(receiptCents) &&
    Math.abs(numericAmountInput * 100 - receiptCents) < 0.000001;
  const extraCents = receiptCents - requiredCents;
  const amountAccepted = hasValidAmount && requiredCents > 0 &&
    extraCents >= 0 && extraCents <= MAX_RECEIPT_EXTRA_CENTS;
  const amountLabel = paymentStatus === "partially_paid" ? "remaining balance" : "order total";
  const amountValidationMessage = !hasValidAmount
    ? `Enter the amount shown on your receipt (up to 2 decimal places). It must cover the ${amountLabel} of ${targetRequiredAmount.toFixed(2)} Birr.`
    : requiredCents <= 0
      ? "There is no outstanding balance for this order. Refresh the order before submitting a receipt."
      : `Receipt amount ${numericAmountInput.toFixed(2)} Birr does not match the ${amountLabel} of ${targetRequiredAmount.toFixed(2)} Birr. It is ${(Math.abs(extraCents) / 100).toFixed(2)} Birr ${extraCents < 0 ? "short" : "over, and a receipt can be at most 50.00 Birr over"}. Choose the correct receipt, or correct the reading only if it differs from your receipt. Contact support if you transferred the wrong amount.`;
  const amountFeedbackId = `${receiptInputId}-amount-feedback`;

  return (
    <div
      id="payment-card"
      className="mt-4 scroll-mt-20 overflow-clip rounded-2xl border border-amber-200 bg-linear-to-br from-amber-50/50 via-white to-orange-50/30 shadow-md transition-all duration-500"
    >
      {/* Header Banner */}
      <div
        className={`px-4 py-3 text-white ${
          paymentStatus === "paid"
            ? "bg-emerald-600"
            : paymentStatus === "verifying"
              ? "bg-blue-600"
              : paymentStatus === "partially_paid"
                ? "bg-orange-600"
                : "bg-amber-600"
        }`}
      >
        <div className="flex items-center justify-between">
          <p className="text-xs font-black uppercase tracking-wider">
            {paymentStatus === "paid" && order?.amountPaid > currentTotal
              ? "Overpayment / Refund Due"
              : paymentStatus === "paid"
                ? "Payment Verified"
                : paymentStatus === "verifying"
                  ? "Payment verification pending"
                  : paymentStatus === "partially_paid"
                    ? "Additional Payment Required"
                    : "Payment Required"}
          </p>
          <span className="text-[11px] font-bold bg-white/20 px-2 py-0.5 rounded-full">
            {paymentStatus === "paid" && order?.amountPaid > currentTotal
              ? "Refund Due"
              : paymentStatus === "paid"
                ? "✓ Confirmed"
                : paymentStatus === "verifying"
                  ? "Checking"
                  : paymentStatus === "partially_paid"
                    ? "Shortfall"
                    : "Unpaid"}
          </span>
        </div>
        <p className="mt-1 text-sm font-semibold leading-snug">
          {paymentStatus === "paid" && order?.amountPaid > currentTotal
            ? `Order updated! You previously paid ${order.amountPaid} Birr. An overpayment of ${(order.amountPaid - currentTotal).toFixed(2)} Birr will be refunded in cash upon delivery.`
            : paymentStatus === "paid"
              ? "Your payment was approved. Follow your delivery progress above."
              : paymentStatus === "verifying"
                ? "Receipt received. Our team will verify it while you follow your order. No need to upload it again."
                : paymentStatus === "partially_paid"
                  ? `Order updated: You already paid ${order?.amountPaid} Birr. Remaining balance due: ${remainingDue.toFixed(2)} Birr. Please fulfill your payment by transferring the remaining balance and uploading your screenshot below.`
                  : "Please transfer the total amount and upload a screenshot of the receipt or payment SMS below."}
        </p>
      </div>

      <div className="space-y-4 p-4 text-slate-800">
        {successMessage && (
          <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-800">
            {successMessage}
          </p>
        )}
        {/* Overpayment / Refund Banner */}
        {paymentStatus === "paid" && order?.amountPaid > currentTotal && (
          <div className="rounded-2xl border-2 border-teal-300 bg-teal-50/90 p-4 text-teal-950 flex items-start gap-3 shadow-xs">
            <Coins className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm font-semibold space-y-1">
              <p className="font-black text-teal-900 text-sm">
                💵 Overpayment Refund Scheduled
              </p>
              <p className="text-teal-900 leading-snug">
                You previously paid <strong>{order.amountPaid} Birr</strong>.
                Your updated total is{" "}
                <strong>{currentTotal.toFixed(2)} Birr</strong>.
              </p>
              <p className="text-teal-800 font-extrabold">
                Our delivery runner will hand you{" "}
                <span className="text-teal-950 underline underline-offset-2">
                  {(order.amountPaid - currentTotal).toFixed(2)} Birr in cash
                </span>{" "}
                upon delivery at your dorm!
              </p>
            </div>
          </div>
        )}

        {/* Amount to Pay Card */}
        {Number.isFinite(currentTotal) && currentTotal > 0 && (
          <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/70 p-4 text-amber-950 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-amber-800">
                {paymentStatus === "partially_paid"
                  ? "Remaining Balance To Pay"
                  : "Amount To Pay"}
              </p>
              <p className="mt-1 text-2xl font-black text-amber-950">
                {paymentStatus === "partially_paid"
                  ? (currentTotal - (order?.amountPaid || 0)).toFixed(2)
                  : currentTotal.toFixed(2)}{" "}
                Birr
              </p>
              {paymentStatus === "partially_paid" && (
                <p className="text-xs text-gray-600 font-semibold mt-0.5">
                  Total Order: {currentTotal.toFixed(2)} Birr • Already Paid:{" "}
                  {order?.amountPaid} Birr
                </p>
              )}
            </div>
            {currentTrackingCode && (
              <div className="text-right">
                <p className="text-xs font-black uppercase tracking-wider text-gray-500">
                  Tracking Code
                </p>
                <div className="flex items-center gap-1 mt-1 justify-end">
                  <span className="font-mono text-xs sm:text-sm font-black text-gray-900">
                    {currentTrackingCode}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(currentTrackingCode, "Tracking code copied")
                    }
                    className="p-1 rounded-md text-gray-500 hover:text-amber-700 hover:bg-amber-100 transition cursor-pointer"
                    title="Copy tracking code"
                  >
                    <FiCopy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Shortfall Due Banner (when order was edited and customer owes remaining balance) */}
        {paymentStatus === "partially_paid" && (
          <div className="rounded-2xl border-2 border-orange-300 bg-linear-to-r from-orange-50 via-amber-50 to-orange-50 p-4 text-orange-950 space-y-2.5 shadow-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0" />
              <h4 className="font-black text-sm text-orange-950">
                Additional Payment Required ({remainingDue.toFixed(2)} Birr)
              </h4>
            </div>
            <p className="text-xs sm:text-sm font-semibold text-orange-900 leading-snug">
              You added items to your order. You previously paid{" "}
              <strong>{order?.amountPaid || 0} Birr</strong>. Your updated order
              total is <strong>{currentTotal.toFixed(2)} Birr</strong>.
            </p>
            <p className="text-xs font-bold text-orange-800">
              👉 Please transfer the remaining{" "}
              <strong>{remainingDue.toFixed(2)} Birr</strong> below and upload
              your new transfer screenshot to confirm your updated meal!
            </p>
            {order?.paymentProofUrl && (
              <div className="pt-1 flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setFullImageModal(getProofImageUrl(order.paymentProofUrl))
                  }
                  className="inline-flex items-center gap-1 font-bold text-orange-800 underline underline-offset-2 hover:text-orange-950 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    View previously verified receipt ({order?.amountPaid || 0}{" "}
                    Birr)
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Existing Proof Status Card (if verifying) */}
        {paymentStatus === "verifying" && !showReuploadForm && (
          <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black text-sm text-blue-950 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                Submitted Payment Receipt
              </span>
              <span className="text-xs font-bold text-blue-700 uppercase bg-blue-100 px-2 py-0.5 rounded-md">
                {paymentStatus}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              {order?.transactionRef && (
                <div className="p-2.5 rounded-xl bg-white border border-blue-100">
                  <span className="text-gray-500 block font-semibold text-[11px]">
                    Reference / Txn ID
                  </span>
                  <span className="font-mono font-bold text-gray-900 break-all">
                    {order.transactionRef}
                  </span>
                </div>
              )}
              {order?.amountPaid !== undefined && (
                <div className="p-2.5 rounded-xl bg-white border border-blue-100">
                  <span className="text-gray-500 block font-semibold text-[11px]">
                    Reported Amount
                  </span>
                  <span className="font-black text-gray-900">
                    {order.amountPaid} Birr
                  </span>
                </div>
              )}
            </div>

            {order?.paymentProofUrl && (
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setFullImageModal(getProofImageUrl(order.paymentProofUrl))
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-white border border-blue-200 px-3 py-1.5 rounded-xl hover:bg-blue-100 transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Submitted Receipt</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowReuploadForm(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-upload New Receipt</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bank Account Numbers (if unpaid, partially paid, or user wants to review) */}
        {canUpload && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-wider text-gray-700">
                {paymentStatus === "partially_paid"
                  ? `1. Transfer Remaining Balance (${(currentTotal - (order?.amountPaid || 0)).toFixed(2)} Birr)`
                  : "1. Transfer to any of our accounts:"}
              </p>
              {paymentStatus === "partially_paid" && (
                <span className="text-[11px] font-black text-orange-950 bg-orange-100 px-2.5 py-0.5 rounded-full border border-orange-300">
                  Fulfill Remaining Balance
                </span>
              )}
            </div>
            {PAYMENT_METHODS.map((method) => (
              <div
                key={method.key}
                className="rounded-2xl border-2 border-gray-200 bg-white p-3.5 shadow-xs"
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-gray-800">
                    {method.label}
                  </span>
                  {method.badge && (
                    <span className="text-[10px] font-bold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full border border-gray-200">
                      {method.badge}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-sm sm:text-base font-black tracking-wide text-gray-950 truncate">
                      {method.accountNumber}
                    </p>
                    <p className="text-xs font-bold text-gray-700 truncate">
                      {method.accountName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(method)}
                    className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-2.5 sm:px-3.5 py-1.5 sm:py-2 min-h-[38px] text-xs font-extrabold text-gray-800 hover:bg-amber-50 hover:border-amber-300 active:scale-95 transition cursor-pointer shrink-0"
                  >
                    {copiedKey === method.key ? (
                      <>
                        <FiCheck className="text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <FiCopy />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* IN-APP RECEIPT UPLOAD & OCR VERIFICATION SECTION */}
        {canUpload && (
          <div className="pt-2 border-t border-gray-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-wider text-gray-700">
                {paymentStatus === "partially_paid"
                  ? "2. Upload Screenshot for Remaining Balance"
                  : "2. Upload Screenshot"}
              </p>
              {showReuploadForm && (
                <button
                  type="button"
                  onClick={() => {
                    handleClearSelectedFile();
                    setShowReuploadForm(false);
                  }}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <p className="text-sm text-gray-600">Choose a screenshot of your receipt or payment SMS and check the amount. It must cover the {amountLabel} of {targetRequiredAmount.toFixed(2)} Birr; up to 50 Birr more is fine for a tip or a transfer fee. Our team still verifies the original receipt.</p>
            <form onSubmit={handleSubmitProof} className="receipt-upload-form flex flex-col gap-3">
              <input
                id={receiptInputId}
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                disabled={isUploading}
                aria-label="Choose payment receipt"
                className="sr-only"
              />
              {/* Image Picker Dropzone */}
              {!selectedFile ? (
                <label
                  htmlFor={receiptInputId}
                  onPointerDown={() => {
                    void warmReceiptScanner().catch(() => {});
                  }}
                  className="border-2 border-dashed border-amber-300 hover:border-amber-500 focus-within:ring-2 focus-within:ring-amber-700 bg-amber-50/40 hover:bg-amber-50/70 transition rounded-2xl p-5 flex flex-col items-center justify-center cursor-pointer text-center group"
                >

                  <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mb-2 group-hover:scale-105 transition">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <span className="text-xs sm:text-sm font-black text-gray-900">
                    Tap to Choose Screenshot
                  </span>
                  <span className="text-[11px] text-gray-600 font-medium mt-0.5">
                    Receipt or payment SMS from Telebirr, CBE or CBE Birr (JPG, PNG)
                  </span>
                </label>
              ) : (
                <div className="rounded-2xl border-2 border-gray-200 bg-white p-3 space-y-3">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => setFullImageModal(previewUrl)}
                      className="w-16 h-20 rounded-xl overflow-hidden border border-gray-200 bg-gray-50 shrink-0"
                      aria-label="View selected receipt"
                    >
                      <img src={previewUrl} alt="Receipt preview" className="w-full h-full object-contain" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900 break-all">{selectedFile.name}</p>
                      <p className="text-xs text-gray-500 mt-1">{(selectedFile.size / 1024).toFixed(0)} KB &middot; Tap preview to enlarge</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1">
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={() => {
                            fileInputRef.current.value = "";
                            fileInputRef.current.click();
                          }}
                          className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-amber-800 underline disabled:opacity-50"
                        >
                          <RefreshCw className="w-4 h-4" /> Change receipt
                        </button>
                        <button
                          type="button"
                          onClick={handleClearSelectedFile}
                          disabled={isUploading}
                          className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-rose-700 underline disabled:opacity-50"
                        >
                          <X className="w-4 h-4" /> Remove
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Scanning Animation / Indicator */}
                  {isScanning && (
                    <div
                      role="status"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center gap-2.5 text-xs font-bold text-amber-900"
                    >
                      <Loader2 className="w-4 h-4 text-amber-600 animate-spin shrink-0" />
                      <span className="flex-1">
                        {scanStage === "reference"
                          ? `Reading transaction number${scanProgress > 0 ? `: ${scanProgress}%` : "..."}`
                          : scanStage === "original"
                          ? `Checking original receipt${scanProgress > 0 ? `: ${scanProgress}%` : "..."}`
                          : scanProgress > 0
                            ? `Reading receipt: ${scanProgress}%`
                            : "Preparing automatic reading..."}{" "}
                        You can enter the receipt amount manually while we read it.
                      </span>
                      <button
                        type="button"
                        onClick={stopScan}
                        className="underline min-h-11"
                      >
                        Stop reading
                      </button>
                    </div>
                  )}

                  {/* OCR Parsed / Editable Fields */}
                  <div className="space-y-2.5 pt-1">
                    <dl aria-label="Receipt payment details" className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3 text-sm">
                      <div className="min-w-0">
                        <dt className="text-gray-600">Transaction number</dt>
                        <dd className="font-mono font-bold text-gray-950 break-all mt-1">{refInput || (isScanning ? "Reading..." : "Not entered")}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-gray-600">Amount paid</dt>
                        <dd className="font-bold text-gray-950 break-all mt-1">{amountInput ? `${amountInput} Birr` : isScanning ? "Reading..." : "Not entered"}</dd>
                      </div>
                    </dl>
                    <details className="rounded-xl border border-gray-200 p-3">
                      <summary className="cursor-pointer min-h-11 flex items-center font-semibold text-sm text-amber-800 underline">Check or edit payment details</summary>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {/* Transaction Reference input */}
                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-gray-600 mb-1">
                          Transaction Reference / ID
                        </label>
                        <input
                          type="text"
                          value={refInput}
                          onChange={(e) => {
                            manualEdits.current.reference = true;
                            setRefInput(e.target.value);
                          }}
                          disabled={isUploading}
                          aria-label="Transaction Reference / ID"
                          placeholder="e.g. T261008... or FT..."
                          className="w-full px-3 py-2 text-xs font-mono font-bold border-2 border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none"
                        />
                      </div>

                      {/* Amount Input */}
                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-gray-600 mb-1">
                          Amount Paid (Birr)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={amountInput}
                          onChange={(e) => {
                            manualEdits.current.amount = true;
                            setAmountInput(e.target.value);
                            setErrorMessage("");
                          }}
                          disabled={isUploading}
                          aria-label="Amount Paid (Birr)"
                          aria-invalid={amountInput !== "" && !amountAccepted}
                          aria-describedby={amountFeedbackId}
                          placeholder="Amount shown on receipt"
                          className="w-full px-3 py-2 text-xs font-black border-2 border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    </details>

                    {/* Date Warning Banner */}
                    {ocrWarning && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-800">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{ocrWarning}</span>
                      </div>
                    )}

                    {!amountAccepted && (
                      <div id={amountFeedbackId} role="status" aria-live="polite" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-900 font-semibold">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{amountValidationMessage}</span>
                      </div>
                    )}

                    {amountAccepted && (
                        <div id={amountFeedbackId} role="status" aria-live="polite" className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-800 font-bold">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            {extraCents > 0
                              ? `Receipt is ${(extraCents / 100).toFixed(2)} Birr more than the ${amountLabel} of ${targetRequiredAmount.toFixed(2)} Birr. That's fine for a tip or a transfer fee; our team will check it.`
                              : paymentStatus === "partially_paid"
                                ? `Amount fulfills remaining balance (${numericAmountInput} Birr).`
                                : `Amount matches order total (${numericAmountInput} Birr).`}
                          </span>
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* Error & Success Feedback */}
              {errorMessage && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                  {errorMessage}
                </div>
              )}

              {(selectedFile || refInput.trim()) && (
                <div className="receipt-submit-actions">
                  <button
                    type="submit"
                    disabled={isUploading || !amountAccepted}
                    aria-describedby={selectedFile && !amountAccepted ? amountFeedbackId : undefined}
                    className="w-full min-h-12 py-3 px-4 rounded-xl bg-amber-700 hover:bg-amber-800 active:bg-amber-900 text-white font-bold text-sm shadow-sm transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                    {isUploading ? "Submitting receipt..." : "Submit receipt"}
                  </button>
                </div>
              )}
            </form>
          </div>
        )}

        {/* Telegram fallback link */}
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 text-xs leading-relaxed text-gray-600 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
          <span>Need help or having issues uploading?</span>
          <a
            href={`https://t.me/ABDURAZACQ?text=Payment%20help%20for%20order%20${currentTrackingCode}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-amber-700 underline flex items-center gap-1 self-start sm:self-auto shrink-0"
          >
            Telegram @ABDURAZACQ
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Full-size Image Lightbox Modal */}
      {fullImageModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setFullImageModal(null)}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-2xl overflow-hidden shadow-2xl p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setFullImageModal(null)}
              className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition cursor-pointer z-10"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={fullImageModal}
              alt="Receipt Preview"
              className="w-full max-h-[80vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
