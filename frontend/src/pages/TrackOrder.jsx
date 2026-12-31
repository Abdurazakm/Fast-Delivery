import { useCallback, useEffect, useRef, useState } from "react";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import API from "../api";
import Navbar from "../components/Navbar";
import PageLoader from "../components/PageLoader";
import OrderTracker, {
  FindOrder,
} from "../components/order/tracking/OrderTracker";
import { linkDevice } from "../pushNotifications";
import { getSocket } from "../socket";
import {
  forgetLastOrder,
  getLastOrderCode,
  rememberOrderCode,
} from "../utils/orderCodes";
import { isOpenOrder } from "../utils/orderStatus";

const toTracking = (code) => `/track/${encodeURIComponent(code)}`;

function Page({ user, children }) {
  return (
    <div className="order-page min-h-screen">
      <Navbar user={user} />
      <main className="order-wizard track">{children}</main>
    </div>
  );
}

function Loading() {
  return <PageLoader message="Opening your order…" subtext="" />;
}

/** `/track` without a code: opens the order of this phone or account. */
function CurrentOrder({ user }) {
  const navigate = useNavigate();
  const [code, setCode] = useState(getLastOrderCode);
  const [isLooking, setIsLooking] = useState(
    () => !code && Boolean(localStorage.getItem("token")),
  );

  useEffect(() => {
    if (!isLooking) return;
    let stopped = false;
    API.get("/orders/latest", {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    })
      .then(({ data }) => {
        const orders = Array.isArray(data) ? data : [];
        const order = orders.find(isOpenOrder) || orders[0];
        if (!stopped && order) setCode(order.trackingCode);
      })
      .catch(() => {})
      .finally(() => {
        if (!stopped) setIsLooking(false);
      });
    return () => {
      stopped = true;
    };
  }, [isLooking]);

  if (code) return <Navigate to={toTracking(code)} replace />;
  if (isLooking) return <Loading />;
  return (
    <Page user={user}>
      <FindOrder onFind={(typed) => navigate(toTracking(typed))} />
    </Page>
  );
}

function TrackedOrder({ code, user, availability, serverOffsetMs }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [isChanged] = useState(() => Boolean(location.state?.isChanged));
  const [order, setOrder] = useState(null);
  const [problem, setProblem] = useState(null);
  const hasOrder = useRef(false);

  const load = useCallback(async () => {
    try {
      const { data } = await API.get(
        `/orders/track/${encodeURIComponent(code)}`,
      );
      hasOrder.current = true;
      setOrder(data);
      setProblem(null);
      if (data?.trackingCode) {
        rememberOrderCode(data.trackingCode);
        linkDevice().catch(() => {});
      }
    } catch (err) {
      // Keep showing what we know when only the refresh failed.
      if (hasOrder.current) return;
      if (err.response?.status === 404) {
        forgetLastOrder(code);
        setProblem({ message: `We have no order ${code} for today.` });
      } else {
        setProblem({
          message:
            err.response?.data?.message ||
            "We can't open your order. Check your internet.",
          canRetry: true,
        });
      }
    }
  }, [code]);

  useEffect(() => {
    load();
    // A phone that was asleep or offline missed the live updates.
    const refresh = () => {
      if (!document.hidden && hasOrder.current) load();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  // Said once: not again after a refresh.
  useEffect(() => {
    if (location.state?.isChanged) navigate(location, { replace: true });
  }, [location, navigate]);

  const change = useCallback(
    (update) => setOrder((current) => current && { ...current, ...update }),
    [],
  );

  useEffect(() => {
    const socket = getSocket();
    const onUpdated = (payload) => {
      if (payload?.trackingCode === code) change(payload);
    };
    const onDeleted = (payload) => {
      if (payload?.trackingCode === code) change({ status: "canceled" });
    };
    const onConnect = () => {
      socket.emit("join-order", code);
      if (hasOrder.current) load();
    };

    socket.emit("join-order", code);
    socket.on("connect", onConnect);
    socket.on("order:updated", onUpdated);
    socket.on("order:payment-updated", onUpdated);
    socket.on("order:deleted", onDeleted);

    return () => {
      socket.off("connect", onConnect);
      socket.off("order:updated", onUpdated);
      socket.off("order:payment-updated", onUpdated);
      socket.off("order:deleted", onDeleted);
      // Keep hearing about the latest order: its news shows on every page.
      if (getLastOrderCode() !== code) socket.emit("leave-order", code);
    };
  }, [code, change, load]);

  if (problem) {
    return (
      <Page user={user}>
        <FindOrder
          message={problem.message}
          onRetry={problem.canRetry ? load : undefined}
          onFind={(typed) =>
            typed === code ? load() : navigate(toTracking(typed))
          }
        />
      </Page>
    );
  }
  if (!order) return <Loading />;

  const isSignedIn = Boolean(localStorage.getItem("token"));
  const role = user?.role || (isSignedIn && localStorage.getItem("role")) || "";
  return (
    <Page user={user}>
      {isChanged && (
        <p className="ow-note" role="status">
          Your changes are saved.
        </p>
      )}
      <OrderTracker
        order={order}
        availability={availability}
        serverOffsetMs={serverOffsetMs}
        role={role.toLowerCase()}
        onChange={change}
      />
    </Page>
  );
}

export default function TrackOrder(props) {
  const { code } = useParams();
  return code ? (
    // A new page for every code, so nothing of the last order stays on it.
    <TrackedOrder key={code} code={code} {...props} />
  ) : (
    <CurrentOrder user={props.user} />
  );
}
