import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import API from "../../../api";
import { getSocket } from "../../../socket";
import { forgetLastOrder, getLastOrderCode } from "../../../utils/orderCodes";
import { describeOrder, getStatus } from "../../../utils/orderStatus";
import StatusIcon from "./StatusIcon";
import "./tracking.css";

/** Customers know about delivered orders and the ones they canceled. */
const isNews = (order) =>
  getStatus(order) === "canceled"
    ? !order.statusHistory?.some?.((entry) => entry.by === "customer")
    : getStatus(order) !== "delivered";

async function loadOrders() {
  const token = localStorage.getItem("token");
  if (token) {
    const { data } = await API.get("/orders/latest", {
      headers: { Authorization: `Bearer ${token}` },
    });
    return Array.isArray(data) ? data : [];
  }

  // Guests have no account, but this phone knows the code of their order.
  const code = getLastOrderCode();
  if (!code) return [];
  try {
    const { data } = await API.get(`/orders/track/${encodeURIComponent(code)}`);
    return data?.trackingCode ? [data] : [];
  } catch (err) {
    if (err.response?.status === 404) forgetLastOrder(code);
    throw err;
  }
}

/** The orders that are on their way, above everything else on the home page. */
export default function OpenOrders({ accountId, cutoffTime }) {
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    let stopped = false;
    loadOrders()
      .then((loaded) => !stopped && setOrders(loaded))
      .catch(() => {});

    const socket = getSocket();
    const onUpdated = (payload) =>
      setOrders((current) =>
        current.map((order) =>
          order.trackingCode === payload?.trackingCode
            ? { ...order, ...payload }
            : order,
        ),
      );
    socket.on("order:updated", onUpdated);
    return () => {
      stopped = true;
      socket.off("order:updated", onUpdated);
    };
  }, [accountId]);

  const shown = orders.filter(isNews);
  if (shown.length === 0) return null;
  return (
    <section className="open-orders" aria-label="Your order">
      {shown.map((order) => {
        const { title, text } = describeOrder(order, cutoffTime);
        return (
          <Link
            key={order.trackingCode}
            className="open-order"
            to={`/track/${encodeURIComponent(order.trackingCode)}`}
          >
            <StatusIcon order={order} />
            <span>
              <b>{title}</b>
              {text && <small>{text}</small>}
            </span>
            <ChevronRight aria-hidden="true" />
          </Link>
        );
      })}
    </section>
  );
}
