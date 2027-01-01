import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bell,
  Check,
  Clock,
  Copy,
  HelpCircle,
  KeyRound,
  MapPin,
  Pencil,
  Phone,
  Send,
  X,
} from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import PageLoader from "../components/PageLoader";
import ConnectionProblem from "../components/ConnectionProblem";
import BlockOptions from "../components/BlockOptions";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";
import PasswordInput from "../components/PasswordInput";
import { formatPhone, toBlockAddress } from "../utils/customerDetails";
import { ORDER_AGAIN, refillBasket } from "../utils/basket";
import { getOrderStatus } from "../utils/statusTones";
import { SUPPORT_CALL, SUPPORT_PHONE, SUPPORT_TELEGRAM } from "../utils/support";
import { itemPhoto } from "../utils/foodPhotos";
import { describeOptions, getItemName, isSandwich } from "../utils/orderItems";
import {
  getOrderItems,
  getStatus,
  getStatusLabel,
  isOpenOrder,
} from "../utils/orderStatus";
import {
  getPushNotificationStatus,
  enablePushNotificationsNow,
} from "../pushNotifications";

const TABS = [
  ["history", "Orders", Clock],
  ["address", "Block", MapPin],
  ["security", "Password", KeyRound],
  ["support", "Help", HelpCircle],
];
const DAY = 24 * 60 * 60 * 1000;

/** An order from today that can still be opened on the tracking page. */
const isActiveOrder = (order) =>
  isOpenOrder(order) && Date.now() - new Date(order.createdAt) < DAY;

export default function Profile({ user: propUser, setUser: propSetUser }) {
  const [user, setUser] = useState(propUser || null);
  const [loading, setLoading] = useState(!propUser);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState("history"); // "history" | "address" | "security" | "support"
  const [orderFilter, setOrderFilter] = useState("all"); // "all" | "active" | "delivered"
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [toast, setToast] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);
  const [pushStatus, setPushStatus] = useState("default");

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [blockInput, setBlockInput] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  // 1. Initial Load: User data, Stats, Push status
  useEffect(() => {
    if (!token) {
      navigate("/login", { replace: true });
      return;
    }

    const fetchUserData = async () => {
      let account;
      try {
        const resUser = await API.get("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        account = resUser.data;
        if (typeof propSetUser === "function") {
          propSetUser(account);
        }
      } catch (err) {
        console.error("Auth me error:", err);
        // Only a refused login signs the person out. A weak signal or a server
        // problem says nothing about their login.
        if (err.response?.status === 401) {
          localStorage.removeItem("token");
          if (typeof propSetUser === "function") propSetUser(null);
          navigate("/login", { replace: true });
          return;
        }
        account = propUser;
      } finally {
        setLoading(false);
      }

      if (!account) {
        setLoadFailed(true);
        return;
      }
      setLoadFailed(false);
      setUser(account);
      setNameInput(account.name || "");
      setBlockInput(toBlockAddress(account.block));

      // Fetch order history
      try {
        const resHistory = await API.get("/orders/my-history", {
          headers: { Authorization: `Bearer ${token}` },
        });
        setOrders(resHistory.data || []);
      } catch {
        // Try fallback to /orders/latest
        try {
          const resLatest = await API.get("/orders/latest", {
            headers: { Authorization: `Bearer ${token}` },
          });
          setOrders(Array.isArray(resLatest.data) ? resLatest.data : []);
        } catch {
          setOrders([]);
        }
      } finally {
        setLoadingOrders(false);
      }
    };

    fetchUserData();

    // Check push status
    getPushNotificationStatus().then((status) => {
      setPushStatus(status.permission);
    });
    // propUser is only a fallback here; depending on it would reload in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, navigate, propSetUser, loadAttempt]);

  const retryLoad = () => {
    setLoadFailed(false);
    setLoading(true);
    setLoadAttempt((attempt) => attempt + 1);
  };

  // The app keeps retrying in the background; load the page once it gets through.
  useEffect(() => {
    if (loadFailed && propUser) retryLoad();
  }, [loadFailed, propUser]);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("name");
    setUser(null);
    if (typeof propSetUser === "function") {
      propSetUser(null);
    }
    navigate("/", { replace: true });
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      setToast({ message: "Name cannot be empty.", type: "error" });
      return;
    }

    setSavingProfile(true);
    try {
      const res = await API.put(
        "/auth/profile",
        { name: nameInput.trim(), block: blockInput.trim() },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setUser(res.data.user);
      if (typeof propSetUser === "function") propSetUser(res.data.user);
      setIsEditingProfile(false);
      setToast({ message: "Saved.", type: "success" });
    } catch (err) {
      setToast({
        message: err.response?.data?.message || "Failed to update profile.",
        type: "error",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError("");

    if (!currentPassword) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (!newPassword || newPassword.length < 4) {
      setPasswordError("New password must be at least 4 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      await API.put(
        "/auth/change-password",
        { currentPassword, newPassword },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError("");
      setToast({ message: "Your password is changed.", type: "success" });
    } catch (err) {
      setPasswordError(err.response?.data?.message || "Failed to update password.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleEnablePush = async () => {
    try {
      const res = await enablePushNotificationsNow();
      if (res.enabled) {
        setPushStatus("granted");
        setToast({ message: "Order alerts are on.", type: "success" });
      } else {
        setPushStatus(window.Notification?.permission || "denied");
        setToast({
          message: "Notifications are not allowed. You can allow them in your phone's settings for this site.",
          type: "error",
        });
      }
    } catch {
      setToast({ message: "Could not enable notifications.", type: "error" });
    }
  };

  const handleCopyTracking = (code) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const handleReorder = (order) => {
    refillBasket(order);
    navigate(ORDER_AGAIN);
  };

  const formatOrderDate = (isoString) => {
    if (!isoString) return "";
    try {
      const d = new Date(isoString);
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "Africa/Addis_Ababa",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
    } catch {
      return isoString;
    }
  };

  // Filter orders
  const filteredOrders = orders.filter((o) => {
    if (orderFilter === "active") {
      return isActiveOrder(o);
    }
    if (orderFilter === "delivered") {
      return o.status === "delivered";
    }
    return true;
  });

  const blockField = (
    <label className="ui-field">
      Your block
      <input
        list="profileBlockOptions"
        type="text"
        value={blockInput}
        onChange={(e) => setBlockInput(e.target.value)}
        placeholder="e.g. Block 14"
        className="ui-input"
      />
      <BlockOptions id="profileBlockOptions" />
    </label>
  );

  if (loading) return <PageLoader message="Opening your profile…" />;
  if (loadFailed) return <ConnectionProblem onRetry={retryLoad} />;

  return (
    <div className="ui-page">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <Navbar user={user} />

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-4 sm:pt-8 pb-8 space-y-4">
        <section className="ui-card p-4 sm:p-5">
          <div className="flex items-center gap-3.5">
            <span
              className="grid place-items-center w-14 h-14 shrink-0 rounded-full bg-main text-white text-2xl font-extrabold"
              aria-hidden="true"
            >
              {(user?.name || "U").charAt(0).toUpperCase()}
            </span>
            <div className="flex-1 min-w-0">
              <h1 className="ui-heading break-words">{user?.name || "Student"}</h1>
              <p className="text-muted font-medium">
                {user?.phone ? formatPhone(user.phone) : "No phone"}
                {user?.block && (
                  <span className="whitespace-nowrap">
                    {" "}
                    • {toBlockAddress(user.block)}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsEditingProfile(!isEditingProfile)}
              className="ui-icon-button"
              aria-label={isEditingProfile ? "Close" : "Edit profile"}
            >
              {isEditingProfile ? (
                <X aria-hidden="true" />
              ) : (
                <Pencil aria-hidden="true" />
              )}
            </button>
          </div>

          {isEditingProfile && (
            <form
              onSubmit={handleUpdateProfile}
              className="mt-4 pt-4 border-t border-line grid gap-4 sm:grid-cols-2"
            >
              <label className="ui-field">
                Full name
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="ui-input"
                  placeholder="Enter full name"
                  required
                />
              </label>
              {blockField}
              <button
                type="submit"
                disabled={savingProfile}
                className="ui-main-button sm:col-span-2"
              >
                {savingProfile ? "Saving…" : "Save"}
              </button>
            </form>
          )}
        </section>

        {/* All four parts are in view, none hides off the screen. */}
        <div className="ui-tabs has-icons">
          {TABS.map(([tab, label, icon]) => {
            const Icon = icon;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                aria-pressed={activeTab === tab}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === "history" && (
          <section className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                ["all", "All", orders.length],
                ["active", "Active", orders.filter(isActiveOrder).length],
                [
                  "delivered",
                  "Delivered",
                  orders.filter((o) => o.status === "delivered").length,
                ],
              ].map(([filter, label, count]) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setOrderFilter(filter)}
                  aria-pressed={orderFilter === filter}
                  className={`ui-button px-3.5 ${
                    orderFilter === filter ? "" : "is-white"
                  }`}
                >
                  {label} ({count})
                </button>
              ))}
            </div>

            {loadingOrders ? (
              <p className="ui-card p-8 text-center font-semibold text-muted">
                Loading your orders…
              </p>
            ) : filteredOrders.length === 0 ? (
              <div className="ui-card p-6 text-center">
                <h2 className="ui-heading mb-4">No orders</h2>
                <Link to="/order" className="ui-main-button">
                  Order food
                </Link>
              </div>
            ) : (
              filteredOrders.map((ord) => {
                const { tone } = getOrderStatus(getStatus(ord));
                return (
                  <article
                    key={ord.id || ord.trackingCode}
                    className="ui-card p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-center gap-1">
                      <b className="font-extrabold">{ord.trackingCode}</b>
                      <button
                        type="button"
                        onClick={() => handleCopyTracking(ord.trackingCode)}
                        className="grid place-items-center w-11 h-11 -my-2 rounded-full text-muted"
                        aria-label="Copy tracking code"
                      >
                        {copiedCode === ord.trackingCode ? (
                          <Check className="w-4 h-4 text-good" aria-hidden="true" />
                        ) : (
                          <Copy className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                      <span className={`ui-badge ml-auto ${tone}`}>
                        {getStatusLabel(ord)}
                      </span>
                    </div>

                    <ul className="space-y-2">
                      {getOrderItems(ord).map((item, index) => (
                        <li
                          key={index}
                          className="flex items-center gap-3 font-semibold leading-snug"
                        >
                          <img
                            src={itemPhoto(item)}
                            alt=""
                            width="44"
                            height="44"
                            className="w-11 h-11 shrink-0 rounded-xl object-cover"
                          />
                          {item.quantity || 1} ×{" "}
                          {[
                            getItemName(item),
                            !isSandwich(item.foodType) && describeOptions(item),
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </li>
                      ))}
                    </ul>

                    <p className="flex justify-between gap-3 pt-3 border-t border-line text-sm text-muted">
                      <span className="truncate">{ord.location || "AASTU Dorm"}</span>
                      <span className="shrink-0">{formatOrderDate(ord.createdAt)}</span>
                    </p>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <b className="mr-auto text-lg font-extrabold">
                        {ord.total} Birr
                      </b>
                      <button
                        type="button"
                        onClick={() => handleReorder(ord)}
                        className="ui-button is-soft px-3.5"
                      >
                        Order again
                      </button>
                      {isActiveOrder(ord) && (
                        <Link
                          to={`/track/${encodeURIComponent(ord.trackingCode)}`}
                          className="ui-button"
                        >
                          Track
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}

        {activeTab === "address" && (
          <form
            onSubmit={handleUpdateProfile}
            className="ui-card p-4 sm:p-5 space-y-4"
          >
            {blockField}
            <button
              type="submit"
              disabled={savingProfile}
              className="ui-main-button"
            >
              {savingProfile ? "Saving…" : "Save block"}
            </button>
          </form>
        )}

        {activeTab === "security" && (
          <form
            onSubmit={handleChangePassword}
            className="ui-card p-4 sm:p-5 space-y-4"
          >
            {passwordError && (
              <p role="alert" className="ui-notice is-bad">
                {passwordError}
              </p>
            )}
            <PasswordInput
              label="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <PasswordInput
              label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 4 characters"
              autoComplete="new-password"
              required
            />
            <PasswordInput
              label="New password again"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
            <button
              type="submit"
              disabled={savingPassword}
              className="ui-main-button"
            >
              {savingPassword ? "Saving…" : "Change password"}
            </button>
          </form>
        )}

        {activeTab === "support" && (
          <section className="ui-card divide-y divide-line">
            <div className="ui-row">
              <Bell aria-hidden="true" />
              <span className="flex-1">Order alerts</span>
              {pushStatus === "granted" ? (
                <span className="ui-badge is-good">On</span>
              ) : (
                <button
                  type="button"
                  onClick={handleEnablePush}
                  className="ui-button"
                >
                  Turn on
                </button>
              )}
            </div>
            <a href={SUPPORT_CALL} className="ui-row">
              <Phone aria-hidden="true" />
              Call {SUPPORT_PHONE}
            </a>
            <a
              href={`https://t.me/${SUPPORT_TELEGRAM}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-row"
            >
              <Send aria-hidden="true" />
              Telegram @{SUPPORT_TELEGRAM}
            </a>
          </section>
        )}

        <button
          type="button"
          onClick={handleLogout}
          className="ui-text-button is-red"
        >
          Log out
        </button>
      </main>
      <Footer />
    </div>
  );
}
