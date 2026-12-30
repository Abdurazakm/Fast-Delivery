import React, { useEffect, useState } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";

import Login from "./pages/Login";
import Register from "./pages/Register";
import Home from "./pages/Home";
import Menu from "./pages/Menu";
import PhotoCredits from "./pages/PhotoCredits";
import Profile from "./pages/Profile";
import Orders from "./pages/Orders";
import AdminDashboard from "./pages/admin/AdminDashboard";
import TrackOrder from "./pages/TrackOrder";
import API from "./api"; // Axios instance
import AdminAvailability from "./pages/admin/AdminAvailability";
import Toast from "./pages/Toast";
import { getSocket } from "./socket";
import { initPushNotifications } from "./pushNotifications";
import { onMessageListener } from "./firebase";
import {
  saveNotificationToCollection,
  isDuplicateNotification,
} from "./notificationStore";
import InstallPwaBanner from "./components/InstallPwaBanner";
import MobileBottomNav from "./components/MobileBottomNav";
import PageLoader from "./components/PageLoader";
import ConnectionProblem from "./components/ConnectionProblem";


/* ------------------ Modal ------------------ */
function Modal({ title, message, onClose, closeLabel = "Back to Home" }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-lg p-6 max-w-md w-[90%] z-10">
        <h3 className="text-xl font-semibold text-center mb-4">{title}</h3>
        <div className="text-gray-700 text-center space-y-1 mb-6">
          {message}
        </div>
        <div className="flex justify-center">
          <button
            onClick={onClose}
            className="bg-amber-600 hover:bg-amber-700 transition text-white px-4 py-2 rounded-md"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Dynamic Availability ---------------- */
const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const getEATNowParts = (referenceDate = new Date()) => {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Addis_Ababa",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(referenceDate);
  const dayStr = parts.find((p) => p.type === "weekday")?.value;

  return {
    day: dayMap[dayStr],
    hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0),
    minute: Number(parts.find((p) => p.type === "minute")?.value ?? 0),
  };
};

const checkAvailability = (availability, serverOffsetMs, ignoreCutoff = false) => {
  if (!availability) return true; // default: available

  const now = new Date(Date.now() + serverOffsetMs);
  const { day, hour, minute } = getEATNowParts(now);

  const workingDay = availability.weeklyDays?.some((d) => dayMap[d] === day);

  const [cutoffHour, cutoffMinute] = availability.cutoffTime
    .split(":")
    .map(Number);
  const beforeClosing =
    hour < cutoffHour || (hour === cutoffHour && minute <= cutoffMinute);

  if (availability.isTemporarilyClosed) return false;

  return workingDay && (ignoreCutoff || beforeClosing);
};

/* ---------------- Protected Route ---------------- */
function ProtectedRoute({ children, user, loadingUser, availability, serverOffsetMs }) {
  const navigate = useNavigate();
  const location = useLocation();

  if (loadingUser) {
    return (
      <PageLoader
        message="Checking order availability..."
        subtext="Preparing your campus menu session"
      />
    );
  }
  if (user?.role === "admin") return children;

  const isEmployee = ["employ", "employee"].includes(String(user?.role || "").toLowerCase());
  if (isEmployee && new URLSearchParams(location.search).has("edit")) {
    return (
      <Modal
        title="Adding orders only"
        message="Employees can add orders, but cannot edit or delete existing orders."
        closeLabel="Add a new order"
        onClose={() => navigate("/order", { replace: true })}
      />
    );
  }
  const serviceAvailable = checkAvailability(availability, serverOffsetMs, isEmployee);

  if (!serviceAvailable) {
    const now = new Date(Date.now() + serverOffsetMs);
    const { day } = getEATNowParts(now);
    const workingDay = availability?.weeklyDays?.some(
      (d) => dayMap[d] === day,
    );

    if (availability?.isTemporarilyClosed) {
      return (
        <Modal
          title="⚠️ Service Temporarily Closed"
          message={
            availability.tempCloseReason || "We are temporarily closed."
          }
          onClose={() => navigate("/")}
        />
      );
    }

    return (
      <Modal
        title={
          workingDay ? "⏰ Ordering Time is Over" : "⚠️ Service Unavailable"
        }
        message={
          workingDay ? (
            <>
              <span>
                You can call us directly if we’re still at the Ertib place.
              </span>
              <a href="tel:+251954724664">📞 +251954724664</a>
            </>
          ) : (
            <span>We’re open only on selected days.</span>
          )
        }
        onClose={() => navigate("/")}
      />
    );
  }

  return children;
}
/* ---------------- Staff Protected Route ---------------- */
const STAFF_ROLES = ["admin", "employ", "employee", "supleyer"];

function AdminOrEmployRoute({ children, user, loadingUser, userLoadFailed, onRetryUser }) {
  const navigate = useNavigate();
  const role = (user?.role || "").toLowerCase();
  const isStaff =
    role === "employ" || role === "employee" || role === "supleyer";

  if (loadingUser) {
    return (
      <PageLoader
        message="Verifying staff permissions..."
        subtext="Connecting to Fetan Staff portal"
      />
    );
  }
  if (!user && userLoadFailed) return <ConnectionProblem onRetry={onRetryUser} />;
  if (!user || (role !== "admin" && !isStaff)) {
    return (
      <Modal
        title="⛔ Access Denied"
        message="Only admin or employ accounts can access this page."
        onClose={() => navigate("/")}
      />
    );
  }

  return children;
}

function AdminRoute({ children, user, loadingUser, userLoadFailed, onRetryUser }) {
  const navigate = useNavigate();
  const role = (user?.role || "").toLowerCase();

  if (loadingUser) {
    return (
      <PageLoader
        message="Verifying admin permissions..."
        subtext="Connecting to Fetan Admin portal"
      />
    );
  }
  if (!user && userLoadFailed) return <ConnectionProblem onRetry={onRetryUser} />;
  if (!user || role !== "admin") {
    return (
      <Modal
        title="⛔ Access Denied"
        message="Only administrators can access this page."
        onClose={() => navigate("/")}
      />
    );
  }

  return children;
}

/* ---------------- Main App ---------------- */
function App() {
  const [user, setUser] = useState(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [userLoadFailed, setUserLoadFailed] = useState(false);
  const [userLoadAttempt, setUserLoadAttempt] = useState(0);
  const [availability, setAvailability] = useState(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0); // difference between server and client time
  const [notificationToast, setNotificationToast] = useState(null);

  const handleLoginSuccess = (authenticatedUser) => {
    setUser(authenticatedUser);
    setLoadingUser(false);
    setUserLoadFailed(false);
  };

  const retryLoadUser = () => {
    setLoadingUser(true);
    setUserLoadAttempt((attempt) => attempt + 1);
  };

  // Fetch current user. Only a refused login (401) signs the person out: after
  // a weak signal or a server problem we keep the login and try again.
  useEffect(() => {
    let stopped = false;
    let running = false;
    let retryTimer;
    let retryDelay = 3000;

    const fetchUser = async () => {
      clearTimeout(retryTimer);
      const token = localStorage.getItem("token");
      if (!token) {
        setUserLoadFailed(false);
        setLoadingUser(false);
        return;
      }

      running = true;
      try {
        const res = await API.get("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        // Ignore the answer if they signed out or switched account meanwhile.
        if (stopped || localStorage.getItem("token") !== token) return;
        setUser(res.data);
        setUserLoadFailed(false);
      } catch (err) {
        if (stopped || localStorage.getItem("token") !== token) return;
        console.error(err);
        if (err.response?.status === 401) {
          localStorage.removeItem("token");
          setUser(null);
          setUserLoadFailed(false);
        } else {
          setUserLoadFailed(true);
          retryTimer = setTimeout(fetchUser, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 30000);
        }
      } finally {
        running = false;
        if (!stopped) setLoadingUser(false);
      }
    };

    // Don't wait for the timer when the phone says it is back online.
    const handleOnline = () => {
      if (retryTimer && !running) fetchUser();
    };

    fetchUser();
    window.addEventListener("online", handleOnline);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("online", handleOnline);
    };
  }, [userLoadAttempt]);

  // Fetch availability and server time
  useEffect(() => {
    const fetchAvailabilityAndServerTime = async () => {
      try {
        const [availabilityRes, serverTimeRes] = await Promise.all([
          API.get("/availability"),
          API.get("/server-time"),
        ]);

        setAvailability(availabilityRes.data);

        const serverTime = new Date(serverTimeRes.data.serverTime);
        const localTime = new Date();
        setServerOffsetMs(serverTime - localTime);
      } catch (err) {
        console.error("Error fetching availability or server time:", err);
      }
    };

    fetchAvailabilityAndServerTime();
  }, []);

  useEffect(() => {
    const socket = getSocket();

    const playNotificationChime = () => {
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      } catch {}
    };

    const showNativeNotification = async (payload) => {
      if (!("Notification" in window)) return false;
      if (Notification.permission !== "granted") return false;

      const title = payload.title || "Notification";
      const body = payload.message || "You have a new update.";
      const url =
        payload.url ||
        (payload.trackingCode ? `/track/${payload.trackingCode}` : "/");
      const statusPart = payload.status
        ? `-${payload.status}`
        : payload.paymentStatus
          ? `-${payload.paymentStatus}`
          : "";
      const unifiedTag = payload.orderId
        ? `order-${payload.orderId}${statusPart}`
        : payload.trackingCode
          ? `order-${payload.trackingCode}${statusPart}`
          : "fetan-update";

      try {
        if ("serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.getRegistration();
          if (registration) {
            await registration.showNotification(title, {
              body,
              icon: "/notification-icon.png",
              badge: "/notification-badge.png",
              tag: unifiedTag,
              renotify: true,
              requireInteraction: true,
              data: { url },
            });
            return true;
          }
        }

        const notif = new Notification(title, {
          body,
          icon: "/notification-icon.png",
          badge: "/notification-badge.png",
          tag: unifiedTag,
          renotify: true,
          requireInteraction: true,
          data: { url },
        });
        notif.onclick = () => {
          window.focus();
          if (url) {
            window.location.href = url;
          }
        };
        return true;
      } catch (err) {
        return false;
      }
    };

    const handleNotification = async (payload) => {
      if (!payload?.message) return;

      // Prevent duplicate notification popups if both Socket and FCM deliver
      if (isDuplicateNotification(payload)) return;

      // Play soft alert chime
      playNotificationChime();

      // 1. Save directly into notification collection for top-right bell dropdown
      saveNotificationToCollection(payload);

      // 2. If the user is currently viewing the website, show the in-app interactive toast
      if (typeof document !== "undefined" && !document.hidden) {
        const title = payload.title ? `${payload.title}: ` : "";
        let toastType = "info";
        if (payload.type === "payment" || payload.type === "payment-status") {
          toastType =
            payload.paymentStatus === "rejected"
              ? "error"
              : payload.paymentStatus === "paid"
                ? "success"
                : "payment";
        } else if (payload.type === "status") {
          toastType =
            payload.status === "canceled" || payload.status === "no_show"
              ? "error"
              : "success";
        }

        setNotificationToast({
          type: toastType,
          message: `${title}${payload.message}`,
          url:
            payload.url ||
            (payload.trackingCode
              ? `/track/${payload.trackingCode}`
              : undefined),
        });
        return;
      }

      // 3. If tab is in background or minimized, trigger native OS notification
      await showNativeNotification(payload);
    };

    const handleBroadcast = (payload) => {
      // ONLY show broadcast popups/toasts if it's an announcement (prevent other users' orders from showing)
      if (payload?.type === "announcement") {
        handleNotification(payload);
      }
    };

    const handleOrderNotification = (payload) => {
      // Targeted for this user's specific order
      handleNotification(payload);
    };

    // Firebase foreground push listener with cleanup
    const unsubscribeFCM = onMessageListener((fcmPayload) => {
      const data = {
        title: fcmPayload.data?.title || fcmPayload.notification?.title || "Fetan Delivery",
        message: fcmPayload.data?.message || fcmPayload.data?.body || fcmPayload.notification?.body,
        url: fcmPayload.data?.url || fcmPayload.data?.click_action || "/",
        type: fcmPayload.data?.type || "status",
        orderId: fcmPayload.data?.orderId,
        trackingCode: fcmPayload.data?.trackingCode,
        status: fcmPayload.data?.status,
        paymentStatus: fcmPayload.data?.paymentStatus,
      };
      if (data.message) {
        handleNotification(data);
      }
    });

    socket.on("notification:broadcast", handleBroadcast);
    socket.on("order:notification", handleOrderNotification);
    if (user?.role === "admin") {
      socket.on("admin:order-notification", handleOrderNotification);
    }

    return () => {
      if (typeof unsubscribeFCM === "function") unsubscribeFCM();
      socket.off("notification:broadcast", handleBroadcast);
      socket.off("order:notification", handleOrderNotification);
      socket.off("admin:order-notification", handleOrderNotification);
    };
  }, [user?.role]);

  // Join targeted user/phone/order socket rooms with automatic reconnect handling
  useEffect(() => {
    const socket = getSocket();

    const syncRooms = () => {
      // The dashboard's live orders come through this room, for all staff.
      if (STAFF_ROLES.includes(String(user?.role || "").toLowerCase())) {
        socket.emit("join-admin");
      } else {
        socket.emit("leave-admin");
      }

      if (user?.id) {
        socket.emit("join-user", user.id);
      }
      if (user?.phone) {
        socket.emit("join-phone", user.phone);
      }

      // Guest phone and tracking code rooms
      const guestPhone = localStorage.getItem("last_order_phone");
      if (guestPhone) {
        socket.emit("join-phone", guestPhone);
      }

      const lastTracking = localStorage.getItem("last_order_tracking");
      if (lastTracking) {
        socket.emit("join-order", lastTracking);
      }
    };

    syncRooms();
    socket.on("connect", syncRooms);

    return () => {
      socket.off("connect", syncRooms);
      if (user?.id) socket.emit("leave-user", user.id);
      if (user?.phone) socket.emit("leave-phone", user.phone);
      const guestPhone = localStorage.getItem("last_order_phone");
      if (guestPhone) socket.emit("leave-phone", guestPhone);
    };
  }, [user?.id, user?.phone, user?.role]);

  // Sync FCM token with user or phone whenever user changes
  useEffect(() => {
    initPushNotifications()
      .then(() => {
        const fcmToken = localStorage.getItem("fcm_token");
        if (fcmToken && (user?.phone || localStorage.getItem("last_order_phone"))) {
          API.post("/notifications/register-token", {
            token: fcmToken,
            phone: user?.phone || localStorage.getItem("last_order_phone"),
            trackingCode: localStorage.getItem("last_order_tracking"),
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }, [user?.phone, user?.id]);

  function SeoManager() {
    const location = useLocation();

    useEffect(() => {
      const siteUrl = "https://fetan.delivery";
      const defaultImage = `${siteUrl}/pwa-512x512.png`;

      const routeSeo = {
        "/": {
          title:
            "Fetan Delivery | AASTU Food Delivery in Addis Ababa",
          description:
            "Order Ertib, Wrap, Fetira, Sambusa, donuts, and boiled eggs at AASTU in Addis Ababa. Get food delivered to your dorm with Fetan Delivery.",
          robots: "index, follow",
        },
        "/menu": {
          title: "Campus Menu | Fetan Delivery AASTU",
          description:
            "Explore the Fetan Delivery menu at AASTU. Check prices and availability for Ertib, Wrap, Fetira, Sambusa, donuts, and boiled eggs.",
          robots: "index, follow",
        },
        "/order": {
          title: "Order Now | Fetan Delivery AASTU",
          description:
            "Order Ertib, Wrap, Fetira, Sambusa, donuts, and boiled eggs with Fetan Delivery. Customize your meal for delivery to your AASTU dorm in Addis Ababa.",
          robots: "index, follow",
        },
        "/login": {
          title: "Login | Fetan Delivery",
          description:
            "Login to your Fetan Delivery account to place and track food delivery orders inside AASTU, Addis Ababa.",
          robots: "noindex, follow",
        },
        "/profile": {
          title: "My Profile | Fetan Delivery AASTU",
          description:
            "View and manage your Fetan Delivery student profile, dorm block, and recent orders inside AASTU.",
          robots: "noindex, follow",
        },
        "/register": {
          title: "Register | Fetan Delivery",
          description:
            "Create your Fetan Delivery account and start ordering fast food delivery inside Addis Ababa Science and Technology University (AASTU).",
          robots: "noindex, follow",
        },
      };

      const isTrackingPage = location.pathname.startsWith("/track/");
      const seo = isTrackingPage
        ? {
            title: "Track Order | Fetan Delivery",
            description:
              "Track your Fetan Delivery order in real time inside AASTU, Addis Ababa.",
            robots: "noindex, nofollow",
          }
        : routeSeo[location.pathname] || routeSeo["/"];

      const keywords =
        "AASTU food delivery, Addis Ababa Science and Technology University food delivery, Addis Ababa university food delivery, m tuludimtu delivery, leyl's fast food delivery, ertib delivery, wrap delivery, sambusa delivery, boiled egg delivery, Fetan Delivery, fetan.delivery, fast food delivery Addis Ababa";

      const updateMetaByName = (name, content) => {
        let tag = document.querySelector(`meta[name=\"${name}\"]`);
        if (!tag) {
          tag = document.createElement("meta");
          tag.setAttribute("name", name);
          document.head.appendChild(tag);
        }
        tag.setAttribute("content", content);
      };

      const updateMetaByProperty = (property, content) => {
        let tag = document.querySelector(`meta[property=\"${property}\"]`);
        if (!tag) {
          tag = document.createElement("meta");
          tag.setAttribute("property", property);
          document.head.appendChild(tag);
        }
        tag.setAttribute("content", content);
      };

      const pageUrl = `${siteUrl}${location.pathname}`;

      document.title = seo.title;
      updateMetaByName("description", seo.description);
      updateMetaByName("keywords", keywords);
      updateMetaByName("robots", seo.robots);
      updateMetaByName("twitter:card", "summary_large_image");
      updateMetaByName("twitter:title", seo.title);
      updateMetaByName("twitter:description", seo.description);
      updateMetaByName("twitter:image", defaultImage);

      updateMetaByProperty("og:type", "website");
      updateMetaByProperty("og:site_name", "Fetan Delivery");
      updateMetaByProperty("og:title", seo.title);
      updateMetaByProperty("og:description", seo.description);
      updateMetaByProperty("og:url", pageUrl);
      updateMetaByProperty("og:image", defaultImage);

      let canonical = document.querySelector("link[rel='canonical']");
      if (!canonical) {
        canonical = document.createElement("link");
        canonical.setAttribute("rel", "canonical");
        document.head.appendChild(canonical);
      }
      canonical.setAttribute("href", pageUrl);
    }, [location.pathname]);

    return null;
  }

  function NotificationToastManager({ toast, onClose }) {
    const navigate = useNavigate();
    if (!toast) return null;

    const handleClick = () => {
      onClose();
      if (toast.url) {
        if (toast.url.startsWith("/")) {
          navigate(toast.url);
          if (toast.url.includes("#")) {
            const hash = toast.url.slice(toast.url.indexOf("#"));
            setTimeout(() => {
              const el = document.querySelector(hash);
              if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "start" });
                el.classList.add(
                  "ring-4",
                  "ring-amber-400",
                  "ring-offset-4",
                  "shadow-2xl",
                );
                setTimeout(() => {
                  el.classList.remove(
                    "ring-4",
                    "ring-amber-400",
                    "ring-offset-4",
                    "shadow-2xl",
                  );
                }, 3000);
              }
            }, 150);
          }
        } else {
          window.location.href = toast.url;
        }
      }
    };

    return (
      <Toast
        message={toast.message}
        type={toast.type}
        onClick={toast.url ? handleClick : undefined}
        onClose={onClose}
        duration={5000}
      />
    );
  }

  return (
    <Router>
      <SeoManager />
      <InstallPwaBanner />
      <NotificationToastManager
        toast={notificationToast}
        onClose={() => setNotificationToast(null)}
      />
      <Routes>
        <Route
          path="/"
          element={
            <Home
              user={user}
              availability={availability}
              serverOffsetMs={serverOffsetMs}
            />
          }
        />
        <Route
          path="/menu"
          element={
            <Menu
              user={user}
              availability={availability}
              serverOffsetMs={serverOffsetMs}
            />
          }
        />
        <Route path="/photo-credits" element={<PhotoCredits user={user} />} />
        <Route
          path="/order"
          element={
            <ProtectedRoute
              user={user}
              loadingUser={loadingUser}
              availability={availability}
              serverOffsetMs={serverOffsetMs}
            >
              <Orders user={user} serverOffsetMs={serverOffsetMs} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/login"
          element={<Login onLoginSuccess={handleLoginSuccess} />}
        />
        <Route
          path="/register"
          element={<Register onLoginSuccess={handleLoginSuccess} />}
        />
        <Route
          path="/profile"
          element={<Profile user={user} setUser={setUser} />}
        />
        <Route
          path="/admin"
          element={
            <AdminOrEmployRoute
              user={user}
              loadingUser={loadingUser}
              userLoadFailed={userLoadFailed}
              onRetryUser={retryLoadUser}
            >
              <AdminDashboard user={user} />
            </AdminOrEmployRoute>
          }
        />
        <Route
          path="/availability"
          element={
            <AdminRoute
              user={user}
              loadingUser={loadingUser}
              userLoadFailed={userLoadFailed}
              onRetryUser={retryLoadUser}
            >
              <AdminAvailability user={user} />
            </AdminRoute>
          }
        />
        <Route path="/track/:code" element={<TrackOrder />} />
        <Route path="/orders/track/:code" element={<TrackOrder />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <MobileBottomNav user={user} />
    </Router>
  );
}

export default App;
