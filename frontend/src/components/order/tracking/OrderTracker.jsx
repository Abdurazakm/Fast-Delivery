import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Banknote,
  Check,
  Pencil,
  PhoneCall,
  Search,
  Send,
  Share2,
} from "lucide-react";
import API from "../../../api";
import PaymentInstructionsCard from "../../PaymentInstructionsCard";
import PushNotificationPrompt from "../../PushNotificationPrompt";
import WizardDialog from "../wizard/WizardDialog";
import OptionTags from "../wizard/OptionTags";
import { isSpecial } from "../wizard/choices";
import StatusIcon from "./StatusIcon";
import { ORDER_AGAIN, refillBasket } from "../../../utils/basket";
import { itemPhoto } from "../../../utils/foodPhotos";
import {
  FOOD_TYPE_LABELS,
  isPlainFood,
  isSandwich,
} from "../../../utils/orderItems";
import {
  canStillChange,
  describeOrder,
  formatBirr,
  getOrderItems,
  getPayment,
  getStatus,
  isOpenOrder,
  mustPayFirst,
  ORDER_STEPS,
} from "../../../utils/orderStatus";
import { formatTime, getClosedReason } from "../../../utils/serviceHours";
import { getTelegramLink, SUPPORT_CALL } from "../../../utils/support";
import "../wizard/wizard.css";
import "./tracking.css";

/** The server's time, so that a page left open notices when ordering closes. */
function useNow(serverOffsetMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);
  return now + (Number.isFinite(serverOffsetMs) ? serverOffsetMs : 0);
}

function Steps({ status }) {
  const current = ORDER_STEPS.findIndex((step) => step.status === status);
  return (
    <ol className="track-steps" aria-label="Progress">
      {ORDER_STEPS.map(({ label }, index) => {
        const isDone = index < current || status === "delivered";
        return (
          <li
            key={label}
            className={isDone ? "is-done" : index === current ? "is-now" : ""}
            aria-current={index === current ? "step" : undefined}
          >
            <i aria-hidden="true">{isDone && <Check />}</i>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function Status({ order, cutoffTime, now }) {
  const status = getStatus(order);
  const { title, text } = describeOrder(order, cutoffTime, now);

  return (
    <section
      id="order-next-step"
      tabIndex={-1}
      aria-labelledby="order-status"
      className={`ow-card track-status is-${status}`}
    >
      <div className="track-headline" aria-live="polite" aria-atomic="true">
        <StatusIcon order={order} />
        <div>
          <h1 id="order-status">{title}</h1>
          {text && <p>{text}</p>}
        </div>
      </div>
      {status === "no_show" && (
        <a className="ow-main-button" href={SUPPORT_CALL}>
          Call us
        </a>
      )}
      {/* While the customer has to pay, that is the only thing to look at. */}
      {ORDER_STEPS.some((step) => step.status === status) && !mustPayFirst(order) && (
        <Steps status={status} />
      )}
    </section>
  );
}

function PaymentLine({ order }) {
  const { kind, due, refund } = getPayment(order);
  const status = getStatus(order);
  if (kind === "cash" && status === "delivered") return null;

  const Icon = kind === "cash" ? Banknote : Check;
  return (
    <section id="payment-card" className="ow-card track-line" aria-label="Payment">
      <Icon aria-hidden="true" />
      <p>
        <b>{kind === "cash" ? `Pay ${formatBirr(due)} Birr in cash` : "Paid"}</b>
        {kind === "cash" && (
          <small>
            {canStillChange(order) ? "When your food arrives" : "To the rider"}
          </small>
        )}
        {refund > 0 && isOpenOrder(order) && (
          <small>The rider gives you {formatBirr(refund)} Birr back in cash</small>
        )}
      </p>
    </section>
  );
}

function getLinePrice(item) {
  const price =
    Number(item.lineTotal) ||
    (Number(item.unitPrice) || 0) * (Number(item.quantity) || 1);
  return price ? `${formatBirr(price)} Birr` : "";
}

function Food({ order, children }) {
  return (
    <section className="ow-card track-food" aria-label="Your food">
      <ul>
        {getOrderItems(order).map((item, index) => (
          <li key={index}>
            <img src={itemPhoto(item)} alt="" width="56" height="56" />
            <div>
              <b>
                {Number(item.quantity) || 1} ×{" "}
                {isSandwich(item.foodType) && isSpecial(item) && "Special "}
                {FOOD_TYPE_LABELS[item.foodType] || "Ertib"}
              </b>
              {!isPlainFood(item.foodType) && <OptionTags item={item} />}
            </div>
            <span>{getLinePrice(item)}</span>
          </li>
        ))}
      </ul>
      <p className="track-total">
        Total <b>{formatBirr(Number(order.total) || 0)} Birr</b>
      </p>
      {children}
    </section>
  );
}

function CancelDialog({ order, onCanceled, onClose }) {
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const { paid, kind } = getPayment(order);
  const hasPaid = paid > 0 || kind === "checking" || kind === "paid";

  const cancel = async () => {
    setIsSending(true);
    setError("");
    try {
      const { data } = await API.delete(
        `/orders/track/${encodeURIComponent(order.trackingCode)}`,
      );
      onCanceled(data?.order || { status: "canceled" });
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Your order was not canceled. Check your internet and try again.",
      );
      setIsSending(false);
    }
  };

  return (
    <WizardDialog title="Cancel this order?" onClose={onClose}>
      <p>
        You won't get this food.
        {hasPaid && " Call us about the money you sent."}
      </p>
      {error && (
        <p className="ow-hint is-wrong" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="ow-main-button" onClick={onClose}>
        Keep my order
      </button>
      <button
        type="button"
        className="ow-second-button track-danger"
        onClick={cancel}
        disabled={isSending}
      >
        {isSending ? "Canceling…" : "Cancel order"}
      </button>
    </WizardDialog>
  );
}

/** Changing and canceling, or why that is not possible any more. */
function Changes({ order, availability, role, now, onCancel }) {
  if (["employ", "employee"].includes(role)) {
    return isOpenOrder(order) ? (
      <p className="track-why">
        Employees can add orders, but cannot edit or delete existing orders.
      </p>
    ) : null;
  }
  const isAdmin = role === "admin";
  if (isAdmin ? !isOpenOrder(order) : !canStillChange(order)) return null;

  const closed = isAdmin ? null : getClosedReason(availability, new Date(now));
  if (closed) {
    return (
      <p className="track-why">
        {closed === "time"
          ? `Changes closed at ${formatTime(availability.cutoffTime)}.`
          : "We are closed, so this order can't be changed here."}{" "}
        Something wrong? Call us.
      </p>
    );
  }

  return (
    <div className="track-changes">
      <Link to={`/order?edit=${encodeURIComponent(order.trackingCode)}`}>
        <Pencil aria-hidden="true" />
        Change order
      </Link>
      <button type="button" className="track-danger" onClick={onCancel}>
        Cancel order
      </button>
    </div>
  );
}

function CodeAndHelp({ code }) {
  const [isCopied, setIsCopied] = useState(false);

  const share = async () => {
    const url = `${window.location.origin}/track/${encodeURIComponent(code)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Order ${code}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    } catch {
      // They closed the share menu, or the phone does not allow copying.
    }
  };

  return (
    <section className="track-help" aria-label="Help">
      <div>
        <a href={SUPPORT_CALL}>
          <PhoneCall aria-hidden="true" />
          Call us
        </a>
        <a
          href={getTelegramLink(`Hello, I need help with order ${code}`)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Send aria-hidden="true" />
          Telegram
        </a>
      </div>
      <p>
        <span>
          Order code <b>{code}</b>
        </span>
        <button type="button" onClick={share}>
          <Share2 aria-hidden="true" />
          {isCopied ? "Link copied" : "Share"}
        </button>
      </p>
    </section>
  );
}

const HISTORY_LABELS = { order_edited: "Order changed" };

/** Every change with its time, for staff only. */
function History({ order }) {
  const entries = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  if (entries.length === 0) return null;
  return (
    <details className="ow-card track-history">
      <summary>History (staff only)</summary>
      <ol>
        {entries.map((entry, index) => (
          <li key={index}>
            <span>
              {entry.note ||
                HISTORY_LABELS[entry.type] ||
                String(entry.status || entry.type || "update").replaceAll("_", " ")}
              {entry.by && ` (by ${entry.by})`}
            </span>
            <time dateTime={entry.at}>
              {new Date(entry.at).toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Everything after ordering, on one page: where the food is and what to do. */
export default function OrderTracker({
  order,
  availability,
  serverOffsetMs,
  role,
  onChange,
}) {
  const [isCanceling, setIsCanceling] = useState(false);
  const now = useNow(serverOffsetMs);
  const status = getStatus(order);
  const payment = getPayment(order);
  const isStaff = ["admin", "employ", "employee", "supleyer"].includes(role);
  const canOrder = !getClosedReason(availability, new Date(now));

  return (
    <>
      <Status order={order} cutoffTime={availability?.cutoffTime} now={now} />

      {["delivered", "canceled"].includes(status) && canOrder && (
        <Link
          className="ow-main-button"
          to={ORDER_AGAIN}
          onClick={() => refillBasket(order)}
        >
          Order again
        </Link>
      )}

      {status !== "canceled" &&
        (["cash", "paid"].includes(payment.kind) ? (
          <PaymentLine order={order} />
        ) : (
          <PaymentInstructionsCard order={order} onOrderUpdated={onChange} />
        ))}

      {canStillChange(order) && !isStaff && <PushNotificationPrompt />}

      <Food order={order}>
        <Changes
          order={order}
          availability={availability}
          role={role}
          now={now}
          onCancel={() => setIsCanceling(true)}
        />
      </Food>

      <CodeAndHelp code={order.trackingCode} />
      {isStaff && <History order={order} />}

      {isCanceling && (
        <CancelDialog
          order={order}
          onCanceled={(canceled) => {
            setIsCanceling(false);
            onChange(canceled);
            window.scrollTo({ top: 0 });
          }}
          onClose={() => setIsCanceling(false)}
        />
      )}
    </>
  );
}

/** For someone without an order on this phone, or with a code we don't know. */
export function FindOrder({ message, onFind, onRetry }) {
  const [digits, setDigits] = useState("");
  const [isUnfinished, setIsUnfinished] = useState(false);

  const find = (event) => {
    event.preventDefault();
    if (digits.length === 6) onFind(`FD-${digits}`);
    else setIsUnfinished(true);
  };

  return (
    <section className="track-find">
      <Search aria-hidden="true" />
      <h1>Track your order</h1>
      {message && (
        <p className="ow-hint is-wrong" role="alert">
          {message}
        </p>
      )}
      {onRetry && (
        <button type="button" className="ow-main-button" onClick={onRetry}>
          Try again
        </button>
      )}
      <form onSubmit={find}>
        <label htmlFor="order-code">Type your order code</label>
        {/* Every code is FD- and six numbers, so only the numbers are typed. */}
        <div className="track-code">
          <b aria-hidden="true">FD-</b>
          <input
            id="order-code"
            inputMode="numeric"
            autoComplete="off"
            placeholder="123456"
            value={digits}
            onChange={(event) => {
              setDigits(event.target.value.replace(/\D/g, "").slice(0, 6));
              setIsUnfinished(false);
            }}
          />
        </div>
        {isUnfinished && (
          <p className="ow-hint is-wrong" role="alert">
            The code has 6 numbers, such as FD-123456.
          </p>
        )}
        <button
          type="submit"
          className={onRetry ? "ow-second-button" : "ow-main-button"}
        >
          Find my order
        </button>
      </form>
      <Link className="ow-second-button" to="/order">
        No order yet? Order food
      </Link>
    </section>
  );
}
