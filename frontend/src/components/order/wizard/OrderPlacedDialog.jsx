import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Phone, Send } from "lucide-react";
import API from "../../../api";
import Pair from "./Pair";
import Dialog from "../../Dialog";
import { formatPhone } from "../../../utils/customerDetails";
import {
  buildPaymentMessage,
  buildTrackingMessage,
  getTrackingLink,
} from "../../../utils/orderMessages";

const MESSAGES = {
  payment: { label: "Payment", build: buildPaymentMessage, type: "payment_reminder" },
  tracking: { label: "Tracking", build: buildTrackingMessage, type: "confirmation" },
};

/** Staff have placed an order: text the customer, then take the next one. */
export default function OrderPlacedDialog({ order, onNext }) {
  const needsPayment =
    order.paymentMethod === "online" && order.paymentStatus !== "paid";
  const [kind, setKind] = useState(needsPayment ? "payment" : "tracking");
  const [text, setText] = useState(() => MESSAGES[kind].build(order));
  const [isCopied, setIsCopied] = useState(false);
  const [isSmsOpen, setIsSmsOpen] = useState(false);
  const phone = order.customerPhone;

  const pick = (next) => {
    setKind(next);
    setText(MESSAGES[next].build(order));
    setIsCopied(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setIsCopied(true);
    } catch (err) {
      console.warn("Could not copy the message:", err);
    }
  };

  // The staff member's own SMS app sends it; the server only notes that it was.
  const noteSms = () => {
    setIsSmsOpen(true);
    API.post("/orders/log-sms", {
      orderId: order.orderId,
      trackingCode: order.trackingCode,
      type: MESSAGES[kind].type,
      messageText: text,
      recipientPhone: phone,
    }).catch((err) => console.error("Could not note the SMS:", err));
  };
  const separator = /iPad|iPhone|iPod/.test(navigator.userAgent) ? "&" : "?";

  const sendSms = (
    <a
      className={isSmsOpen ? "ui-text-button" : "ui-main-button"}
      href={`sms:${phone}${separator}body=${encodeURIComponent(text)}`}
      onClick={noteSms}
    >
      {isSmsOpen ? "Send SMS again" : "Send SMS"}
    </a>
  );

  return (
    <Dialog title="Order placed" onClose={onNext}>
      <p className="ow-placed">
        <b>{order.trackingCode}</b>
        <span>
          {order.customerLocation} • {formatPhone(phone)}
        </span>
        <span>
          {order.total} Birr {order.paymentMethod === "cod" ? "cash" : "transfer"}
        </span>
      </p>
      {needsPayment && (
        <Pair
          name="Message"
          answers={Object.entries(MESSAGES).map(([name, { label }]) => ({
            label,
            isChosen: kind === name,
            onPick: () => pick(name),
          }))}
        />
      )}
      <textarea
        className="ui-input mb-4"
        aria-label="Message to the customer"
        rows={4}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setIsCopied(false);
        }}
      />
      {!isSmsOpen && sendSms}
      <div className="ow-small-buttons">
        <button type="button" className="ui-button is-soft" onClick={copy}>
          {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {isCopied ? "Copied" : "Copy"}
        </button>
        <a
          className="ui-button is-soft"
          href={`https://t.me/share/url?url=${encodeURIComponent(getTrackingLink(order.trackingCode))}&text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Send aria-hidden="true" />
          Telegram
        </a>
        <a className="ui-button is-soft" href={`tel:${phone}`}>
          <Phone aria-hidden="true" />
          Call
        </a>
      </div>
      {/* Once the SMS is out, the next order is the next step. */}
      <button
        type="button"
        className={isSmsOpen ? "ui-main-button" : "ui-text-button"}
        onClick={onNext}
      >
        New order
      </button>
      {isSmsOpen && sendSms}
      <div className="ow-links">
        <Link to={`/track/${encodeURIComponent(order.trackingCode)}`}>
          See this order
        </Link>
        <Link to="/admin">Dashboard</Link>
      </div>
    </Dialog>
  );
}
