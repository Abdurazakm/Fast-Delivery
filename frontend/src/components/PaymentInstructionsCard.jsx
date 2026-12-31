import { useState, useRef, useEffect, useId } from "react";
import { Check, Copy, ImagePlus, Loader2, ReceiptText } from "lucide-react";
import API from "../api";
import "../receipt.css";
import { scanReceiptImage, warmReceiptScanner } from "../utils/receiptOcr";
import { formatBirr, getPayment } from "../utils/orderStatus";

// A receipt may show up to 50 Birr more than is due (a tip, or a transfer fee
// included in the amount shown). The server applies the same limit.
const MAX_RECEIPT_EXTRA_CENTS = 5000;

const ACCOUNT_NAME = "Abdurazak Mohammed";
const ACCOUNTS = [
  { label: "Telebirr or CBE Birr", number: "0954724664" },
  { label: "CBE bank account", number: "1000528463243" },
];

/** What the customer has to check after we read their receipt, if anything. */
function describeReading({ amount, reference, reviewWarning, dateWarning, isOldDate }) {
  const warnings = [
    !amount
      ? "We couldn't read the amount. Type the amount on your receipt."
      : !reference
        ? "We couldn't read the transaction number. Type it if you can see it."
        : reviewWarning && "Check that these are the same as on your receipt.",
    (dateWarning || isOldDate) &&
      "This receipt looks older than today. Is it the right one?",
  ];
  return warnings.filter(Boolean).join(" ") || null;
}

/** Paying before the food comes: send the money, then a photo of the receipt. */
export default function PaymentInstructionsCard({ order, onOrderUpdated }) {
  const payment = getPayment(order);
  const isChecking = payment.kind === "checking";

  const [copiedNumber, setCopiedNumber] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStage, setScanStage] = useState("initial");
  const [isUploading, setIsUploading] = useState(false);
  const [showReuploadForm, setShowReuploadForm] = useState(false);

  // Form fields parsed from OCR or manually entered
  const [refInput, setRefInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [ocrWarning, setOcrWarning] = useState(null);
  const [ocrRawText, setOcrRawText] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const fileInputRef = useRef(null);
  const receiptInputId = useId();
  const scanController = useRef(null);
  const manualEdits = useRef({ reference: false, amount: false });
  const canUpload = !isChecking || showReuploadForm;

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
    [order.trackingCode],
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

  const handleCopy = async (number) => {
    try {
      await navigator.clipboard.writeText(number);
      setCopiedNumber(number);
      setTimeout(() => setCopiedNumber(""), 2000);
    } catch {
      // The number stays on the screen to type over.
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
    setSelectedFile(file);
    // So the photo and what we read from it are both in view.
    e.target.form.scrollIntoView({ behavior: "smooth", block: "start" });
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
        const { reference, amount } = manualEdits.current;
        setOcrWarning(
          describeReading({
            ...ocrResult,
            reference: reference || ocrResult.reference,
            amount: amount || ocrResult.amount,
          }),
        );
        setOcrRawText(ocrResult.rawText || "");
      } else {
        setOcrWarning(
          "We couldn't read this photo. Type the amount on your receipt.",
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
      setErrorMessage("Add a photo of your receipt first.");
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
        `/orders/track/${encodeURIComponent(order.trackingCode)}/payment-proof`,
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        },
      );

      setShowReuploadForm(false);
      handleClearSelectedFile();
      onOrderUpdated(res.data?.order || { paymentStatus: "verifying" });
      requestAnimationFrame(() => {
        document
          .getElementById("order-next-step")
          ?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    } catch (err) {
      console.error("Failed to upload payment proof:", err);
      setErrorMessage(
        err.response?.data?.message ||
          "Your receipt was not sent. Check your internet and try again.",
      );
    } finally {
      setIsUploading(false);
    }
  };

  if (!canUpload) {
    return (
      <section id="payment-card" className="ow-card track-line" aria-label="Payment">
        <ReceiptText aria-hidden="true" />
        <p>
          <b>We're checking your receipt</b>
          <small>You don't need to do anything</small>
          <button type="button" onClick={() => setShowReuploadForm(true)}>
            Wrong photo? Send another
          </button>
        </p>
      </section>
    );
  }

  const due = isChecking ? Number(order.total) || 0 : payment.due;
  const numericAmountInput = Number(amountInput);
  const receiptCents = Math.round(numericAmountInput * 100);
  const requiredCents = Math.round(due * 100);
  const hasValidAmount =
    amountInput.trim() !== "" &&
    Number.isFinite(numericAmountInput) &&
    numericAmountInput > 0 &&
    Number.isSafeInteger(receiptCents) &&
    Math.abs(numericAmountInput * 100 - receiptCents) < 0.000001;
  const extraCents = receiptCents - requiredCents;
  const amountAccepted =
    hasValidAmount &&
    requiredCents > 0 &&
    extraCents >= 0 &&
    extraCents <= MAX_RECEIPT_EXTRA_CENTS;
  const difference = formatBirr(Math.abs(extraCents) / 100);
  const amountValidationMessage =
    requiredCents <= 0
      ? "There is nothing to pay for this order."
      : !hasValidAmount
        ? "Type the amount that is on your receipt."
        : `This is ${difference} Birr ${extraCents < 0 ? "less" : "more"} than the ${formatBirr(due)} Birr to pay. Is it the right receipt? If you sent the wrong amount, call us.`;
  const amountFeedbackId = `${receiptInputId}-amount-feedback`;
  // Not before we tried to read the photo ourselves.
  const showsAmountProblem =
    !amountAccepted && (amountInput !== "" || (!isScanning && !ocrWarning));

  return (
    <section id="payment-card" className="ow-card track-pay" aria-label="Payment">
      {payment.isRejected && (
        <p className="ow-hint is-wrong">
          We couldn't accept your last receipt. Send a clear photo of it, or pay
          again if the money did not go through.
        </p>
      )}
      {payment.paid > 0 && (
        <p className="ow-hint">
          You paid {formatBirr(payment.paid)} of{" "}
          {formatBirr(Number(order.total) || 0)} Birr
        </p>
      )}

      {/* They already sent the money when they only change the photo. */}
      {!isChecking && (
        <>
          <h2>
            <i>1</i> Send {formatBirr(due)} Birr to one of these
          </h2>
          <ul className="track-accounts">
            {ACCOUNTS.map(({ label, number }) => (
              <li key={number}>
                <span>
                  <small>{label}</small>
                  <b>{number}</b>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(number)}
                  aria-label={`Copy ${label} number`}
                >
                  {copiedNumber === number ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <Copy aria-hidden="true" />
                  )}
                  {copiedNumber === number ? "Copied" : "Copy"}
                </button>
              </li>
            ))}
          </ul>
          <p className="track-name">
            Name: <b>{ACCOUNT_NAME}</b>
          </p>
        </>
      )}

      <h2>
        {!isChecking && <i>2</i>} Send us the receipt
      </h2>
      <form onSubmit={handleSubmitProof} className="receipt-upload-form">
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
        {!selectedFile ? (
          <label
            htmlFor={receiptInputId}
            onPointerDown={() => {
              void warmReceiptScanner().catch(() => {});
            }}
            className="ow-add track-photo"
          >
            <ImagePlus aria-hidden="true" />
            <span>
              Add a screenshot
              <small>Of the receipt or the payment SMS</small>
            </span>
          </label>
        ) : (
          <>
            <div className="track-receipt">
              <img src={previewUrl} alt="Your receipt" />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => {
                  fileInputRef.current.value = "";
                  fileInputRef.current.click();
                }}
              >
                Change photo
              </button>
            </div>

            {isScanning && (
              <p role="status" className="track-reading">
                <Loader2 aria-hidden="true" />
                {scanStage === "reference"
                  ? "Reading the transaction number"
                  : scanStage === "original"
                    ? "Checking the receipt again"
                    : "Reading your receipt"}
                {scanProgress > 0 ? ` ${scanProgress}%` : "…"}
              </p>
            )}
            {ocrWarning && <p className="ow-hint is-wrong">{ocrWarning}</p>}

            <label className="track-field">
              Amount on the receipt (Birr)
              <input
                className="ow-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={amountInput}
                onChange={(e) => {
                  manualEdits.current.amount = true;
                  setAmountInput(e.target.value);
                  setErrorMessage("");
                  setOcrWarning(null);
                }}
                disabled={isUploading}
                aria-invalid={amountInput !== "" && !amountAccepted}
                aria-describedby={amountFeedbackId}
              />
            </label>
            <p
              id={amountFeedbackId}
              role="status"
              className={`ow-hint ${showsAmountProblem ? "is-wrong" : ""}`}
            >
              {showsAmountProblem && amountValidationMessage}
              {amountAccepted &&
                extraCents > 0 &&
                `${difference} Birr more than ${formatBirr(due)} Birr. That's fine.`}
            </p>
            <label className="track-field">
              Transaction number
              <input
                className="ow-input"
                type="text"
                value={refInput}
                onChange={(e) => {
                  manualEdits.current.reference = true;
                  setRefInput(e.target.value);
                }}
                disabled={isUploading}
                placeholder="If you can see it"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
          </>
        )}

        {errorMessage && (
          <p role="alert" className="ow-hint is-wrong">
            {errorMessage}
          </p>
        )}

        {selectedFile && (
          <div className="receipt-submit-actions">
            <button
              type="submit"
              className="ow-main-button"
              disabled={isUploading || !amountAccepted}
              aria-describedby={!amountAccepted ? amountFeedbackId : undefined}
            >
              {isUploading ? "Sending…" : "Send receipt"}
            </button>
          </div>
        )}
      </form>
      {isChecking && (
        <button
          type="button"
          className="ow-second-button"
          onClick={() => {
            handleClearSelectedFile();
            setShowReuploadForm(false);
          }}
        >
          Keep the photo I sent
        </button>
      )}
    </section>
  );
}
