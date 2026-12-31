import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  User,
  Phone,
  MapPin,
  LogOut,
  Utensils,
  Bike,
  ExternalLink,
  CheckCircle2,
  Clock,
  ChevronRight,
  RotateCcw,
  KeyRound,
  Bell,
  HelpCircle,
  Copy,
  Check,
  AlertCircle,
  Pencil,
  Building,
} from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import PageLoader from "../components/PageLoader";
import ConnectionProblem from "../components/ConnectionProblem";
import NotificationBell from "../components/NotificationBell";
import Navbar from "../components/Navbar";
import { toBlockAddress } from "../utils/customerDetails";
import { ORDER_AGAIN, refillBasket } from "../utils/basket";
import { describeOptions, FOOD_TYPE_LABELS } from "../utils/orderItems";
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


const FOOD_EMOJIS = {
  ertib: "🍲",
  wrap: "🌯",
  fetira: "🥞",
  sambusa: "🥟",
  donut: "🍩",
  boiled_egg: "🥚",
};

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
      setToast({ message: "Profile details updated successfully!", type: "success" });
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
      setToast({ message: "Password updated successfully!", type: "success" });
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
        setToast({ message: "Push notifications enabled!", type: "success" });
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

  const roleLower = (user?.role || "").toLowerCase();
  const isAdmin = roleLower === "admin";
  const isStaff =
    roleLower === "employ" ||
    roleLower === "employee" ||
    roleLower === "supleyer";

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

  if (loading) {
    return (
      <PageLoader
        message="Loading your profile..."
      />
    );
  }

  if (loadFailed) return <ConnectionProblem onRetry={retryLoad} />;

  return (
    <div className="min-h-screen bg-gray-50/70 text-gray-900 flex flex-col justify-between selection:bg-amber-100 selection:text-amber-900">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Responsive Navbar */}
      <Navbar user={user} />

      {/* Main Container */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-8 pb-28 sm:pb-16">
        <div className="lg:grid lg:grid-cols-12 lg:gap-8 items-start space-y-6 lg:space-y-0">
          {/* Left Column (Desktop 4 cols, sticky): User Identity & Desktop Navigation Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            {/* User Identity Hero Card */}
            <section className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-amber-500 via-orange-500 to-amber-600 text-white flex items-center justify-center font-black text-2xl sm:text-3xl shadow-md shadow-amber-200/80 shrink-0">
                    {user?.name ? user.name.charAt(0).toUpperCase() : "U"}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h1 className="text-lg sm:text-2xl font-black text-gray-950 truncate">
                        {user?.name || "Student"}
                      </h1>
                      {(isAdmin || isStaff) && (
                        <span className="text-[0.6875rem] uppercase font-black px-2.5 py-0.5 rounded-full border bg-gray-50 text-gray-700 border-gray-200">
                          {isAdmin ? "Admin" : "Staff"}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 mt-1 text-xs text-gray-500 font-medium flex-wrap">
                      <span className="flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-gray-400" />
                        <span className="font-mono">{user?.phone || "No phone"}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Building className="w-3.5 h-3.5 text-gray-400" />
                        <span>{toBlockAddress(user?.block) || "No Block Set"}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setIsEditingProfile(!isEditingProfile)}
                  className="min-w-11 min-h-11 justify-center sm:px-3 rounded-xl bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0"
                  title="Edit Profile"
                  aria-label={isEditingProfile ? "Close" : "Edit Profile"}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isEditingProfile ? "Close" : "Edit Profile"}
                  </span>
                </button>
              </div>

              {/* Quick Edit Profile Inline Form */}
              {isEditingProfile && (
                <form
                  onSubmit={handleUpdateProfile}
                  className="mt-4 pt-4 border-t border-gray-100 bg-amber-50/50 p-4 rounded-2xl border border-amber-200/60 space-y-3"
                >
                  <h3 className="text-xs font-black uppercase text-amber-900 tracking-wider">
                    Edit Personal Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="font-bold text-gray-700 block mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        className="w-full min-h-12 px-3 rounded-xl border border-gray-200 bg-white text-base sm:text-sm text-gray-900 font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                        placeholder="Enter full name"
                        required
                      />
                    </div>
                    <div>
                      <label className="font-bold text-gray-700 block mb-1">
                        Default Dorm Block
                      </label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          list="profileEditBlockOptions"
                          type="text"
                          value={blockInput}
                          onChange={(e) => setBlockInput(e.target.value)}
                          placeholder="e.g. Block 14"
                          className="w-full min-h-12 pl-9 pr-3 rounded-xl border border-gray-200 bg-white text-base sm:text-sm text-gray-900 font-bold placeholder:text-gray-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <datalist id="profileEditBlockOptions">
                          {Array.from({ length: 28 }, (_, i) => (
                            <option key={i + 1} value={`Block ${i + 1}`} />
                          ))}
                        </datalist>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="min-h-11 px-4 rounded-xl border border-gray-300 text-sm font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="min-h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-700 text-white text-sm font-bold shadow-xs cursor-pointer disabled:opacity-60"
                    >
                      {savingProfile ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Desktop Navigation Sidebar (visible on lg:) */}
            <nav className="hidden lg:flex flex-col bg-white rounded-3xl border border-gray-200/90 shadow-xs p-2 space-y-1">
              <button
                onClick={() => setActiveTab("history")}
                className={`w-full px-4 py-3 rounded-2xl text-xs font-extrabold flex items-center justify-between transition cursor-pointer ${
                  activeTab === "history"
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4" />
                  <span>Order History</span>
                </div>
                <span
                  className={`text-[0.6875rem] font-black px-2 py-0.5 rounded-full ${
                    activeTab === "history"
                      ? "bg-white/20 text-white"
                      : "bg-gray-100 text-gray-700"
                  }`}
                >
                  {orders.length}
                </span>
              </button>

              <button
                onClick={() => setActiveTab("address")}
                className={`w-full px-4 py-3 rounded-2xl text-xs font-extrabold flex items-center gap-2.5 transition cursor-pointer ${
                  activeTab === "address"
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <MapPin className="w-4 h-4" />
                <span>Dorm & Delivery Block</span>
              </button>

              <button
                onClick={() => setActiveTab("security")}
                className={`w-full px-4 py-3 rounded-2xl text-xs font-extrabold flex items-center gap-2.5 transition cursor-pointer ${
                  activeTab === "security"
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <KeyRound className="w-4 h-4" />
                <span>Password</span>
              </button>

              <button
                onClick={() => setActiveTab("support")}
                className={`w-full px-4 py-3 rounded-2xl text-xs font-extrabold flex items-center gap-2.5 transition cursor-pointer ${
                  activeTab === "support"
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <HelpCircle className="w-4 h-4" />
                <span>Help</span>
              </button>

              <div className="pt-2 border-t border-gray-100 mt-1">
                <button
                  onClick={handleLogout}
                  className="w-full px-4 py-2.5 rounded-2xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition flex items-center gap-2.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Log Out</span>
                </button>
              </div>
            </nav>
          </aside>

          {/* Right Column (Desktop 8 cols): Tab Content Panel */}
          <div className="lg:col-span-8 space-y-6">
            {/* On phones all four sections are in view, none hides off the screen. */}
            <div className="lg:hidden grid grid-cols-4 gap-2">
              {[
                ["history", "Orders", Clock],
                ["address", "Block", MapPin],
                ["security", "Password", KeyRound],
                ["support", "Help", HelpCircle],
              ].map(([tab, label, icon]) => {
                const Icon = icon;
                return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-pressed={activeTab === tab}
                  className={`min-h-14 px-1 py-2 rounded-2xl text-xs font-extrabold flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    activeTab === tab
                      ? "bg-amber-500 text-white shadow-xs"
                      : "bg-white text-gray-700 border border-gray-200"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{label}</span>
                </button>
                );
              })}
            </div>

        {/* TAB 1: ORDER HISTORY */}
        {activeTab === "history" && (
          <section className="space-y-4">
            {/* Filter pills */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setOrderFilter("all")}
                  className={`min-h-10 px-3 rounded-full text-xs font-bold transition cursor-pointer ${
                    orderFilter === "all"
                      ? "bg-amber-500 text-white"
                      : "bg-white text-gray-700 border border-gray-200"
                  }`}
                >
                  All ({orders.length})
                </button>
                <button
                  onClick={() => setOrderFilter("active")}
                  className={`min-h-10 px-3 rounded-full text-xs font-bold transition cursor-pointer ${
                    orderFilter === "active"
                      ? "bg-amber-500 text-white"
                      : "bg-white text-gray-700 border border-gray-200"
                  }`}
                >
                  Active ({orders.filter(isActiveOrder).length})
                </button>
                <button
                  onClick={() => setOrderFilter("delivered")}
                  className={`min-h-10 px-3 rounded-full text-xs font-bold transition cursor-pointer ${
                    orderFilter === "delivered"
                      ? "bg-amber-500 text-white"
                      : "bg-white text-gray-700 border border-gray-200"
                  }`}
                >
                  Delivered ({orders.filter((o) => o.status === "delivered").length})
                </button>
              </div>

              <Link
                to="/order"
                className="min-h-10 text-sm font-extrabold text-amber-800 hover:underline flex items-center gap-1"
              >
                <span>+ New Order</span>
              </Link>
            </div>

            {loadingOrders ? (
              <div className="bg-white rounded-3xl p-8 text-center text-gray-500 text-xs font-bold">
                Loading order history...
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="bg-white rounded-3xl border border-gray-200/80 p-8 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto text-3xl">
                  🍲
                </div>
                <div>
                  <h3 className="font-black text-base text-gray-950">
                    No orders found
                  </h3>
                  <p className="text-xs text-gray-500 font-medium mt-1">
                    {orderFilter === "all"
                      ? "You haven't placed any dorm delivery orders yet."
                      : `No ${orderFilter} orders currently.`}
                  </p>
                </div>
                <Link
                  to="/menu"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-700 text-white font-extrabold text-xs shadow-xs transition"
                >
                  <Utensils className="w-4 h-4" />
                  <span>Explore Campus Menu</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((ord) => {
                  const items = getOrderItems(ord);
                  const isDelivered = getStatus(ord) === "delivered";
                  const isCancelled = ["canceled", "no_show"].includes(
                    getStatus(ord),
                  );

                  return (
                    <div
                      key={ord.id || ord.trackingCode}
                      className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-4 sm:p-5 space-y-3 transition hover:border-amber-300"
                    >
                      {/* Top Row: Tracking Code & Status Pill */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-xs sm:text-sm text-gray-950">
                            {ord.trackingCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyTracking(ord.trackingCode)}
                            className="grid place-items-center w-10 h-10 -my-2 rounded-xl text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition"
                            title="Copy tracking code"
                            aria-label="Copy tracking code"
                          >
                            {copiedCode === ord.trackingCode ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                              isDelivered
                                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                : isCancelled
                                  ? "bg-rose-50 text-rose-800 border-rose-300"
                                  : "bg-amber-50 text-amber-800 border-amber-300"
                            }`}
                          >
                            {getStatusLabel(ord)}
                          </span>
                        </div>
                      </div>

                      {/* Items Summary */}
                      <div className="space-y-1 text-xs">
                        {items.map((it, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between text-gray-700"
                          >
                            <span className="font-semibold flex items-center gap-1.5">
                              <span>{FOOD_EMOJIS[it.foodType || "ertib"] || "🍲"}</span>
                              <span>
                                {it.quantity || 1} ×{" "}
                                {[
                                  FOOD_TYPE_LABELS[it.foodType || "ertib"],
                                  describeOptions(it),
                                ]
                                  .filter(Boolean)
                                  .join(", ")}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Info Bar: Location & Date */}
                      <div className="flex items-center justify-between text-xs text-gray-500 font-medium pt-2 border-t border-gray-100">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-gray-400" />
                          <span className="truncate max-w-[150px] sm:max-w-xs">
                            {ord.location || "AASTU Dorm"}
                          </span>
                        </span>
                        <span>{formatOrderDate(ord.createdAt)}</span>
                      </div>

                      {/* Bottom Row: Total & Action Buttons */}
                      <div className="pt-2 flex items-center justify-between gap-3 border-t border-gray-100">
                        <div>
                          <span className="text-[0.6875rem] text-gray-400 font-bold block uppercase">
                            Total
                          </span>
                          <span className="font-black text-sm sm:text-base text-gray-950">
                            {ord.total}{" "}
                            <span className="text-xs text-amber-800 font-bold">
                              Birr
                            </span>
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleReorder(ord)}
                            className="min-h-11 px-3 rounded-xl border border-gray-200 hover:bg-gray-50 active:bg-gray-100 text-xs font-bold text-gray-700 transition flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                            <span>Order again</span>
                          </button>

                          {isActiveOrder(ord) && (
                            <Link
                              to={`/track/${encodeURIComponent(ord.trackingCode)}`}
                              className="min-h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-700 text-white text-xs font-extrabold shadow-xs transition flex items-center gap-1"
                            >
                              <Bike className="w-3.5 h-3.5" />
                              <span>Track</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: DORM & DELIVERY ADDRESS SETTINGS */}
        {activeTab === "address" && (
          <section className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-base text-gray-950">
                  Your block
                </h3>
              </div>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-4 pt-2">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 block">
                  AASTU Dorm Block
                </label>
                <div className="relative">
                  <MapPin className="w-5 h-5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    list="profileTabBlockOptions"
                    type="text"
                    value={blockInput}
                    onChange={(e) => setBlockInput(e.target.value)}
                    placeholder="e.g. Block 14"
                    className="w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border-2 border-gray-200 text-base sm:text-sm font-semibold text-gray-950 bg-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400 transition"
                  />
                  <datalist id="profileTabBlockOptions">
                    {Array.from({ length: 28 }, (_, i) => (
                      <option key={i + 1} value={`Block ${i + 1}`} />
                    ))}
                  </datalist>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full sm:w-auto min-h-12 px-6 rounded-xl bg-amber-500 hover:bg-amber-700 text-white font-extrabold text-sm shadow-xs transition cursor-pointer disabled:opacity-60"
              >
                {savingProfile ? "Saving..." : "Save block"}
              </button>
            </form>
          </section>
        )}

        {/* TAB 3: SECURITY & PASSWORD */}
        {activeTab === "security" && (
          <section className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-base text-gray-950">
                  Change password
                </h3>
              </div>
            </div>

            {passwordError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{passwordError}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3.5 pt-1">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full min-h-12 px-3.5 rounded-xl border border-gray-200 text-base sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                  placeholder="Enter current password"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    New Password
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full min-h-12 px-3.5 rounded-xl border border-gray-200 text-base sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                    placeholder="Min 4 characters"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-12 px-3.5 rounded-xl border border-gray-200 text-base sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                    placeholder="Repeat new password"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPassword}
                className="w-full sm:w-auto min-h-12 px-6 rounded-xl bg-amber-500 hover:bg-amber-700 text-white font-extrabold text-sm shadow-xs transition cursor-pointer disabled:opacity-60"
              >
                {savingPassword ? "Updating Password..." : "Update Password"}
              </button>
            </form>

            <div className="lg:hidden pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-11 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-sm font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          </section>
        )}

        {/* TAB 4: HELP & NOTIFICATIONS */}
        {activeTab === "support" && (
          <section className="space-y-4">
            {/* Push Notifications Card */}
            <div className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-gray-950">
                    Order alerts
                  </h3>
                </div>
              </div>

              {pushStatus === "granted" ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Enabled</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleEnablePush}
                  className="min-h-11 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-extrabold shadow-xs transition shrink-0 cursor-pointer"
                >
                  Enable Alerts
                </button>
              )}
            </div>

            {/* Direct Customer Support Card */}
            <div className="bg-white rounded-3xl border border-gray-200/90 shadow-xs p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-gray-950">
                    Need help?
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                <a
                  href="tel:+251954724664"
                  className="p-3 rounded-2xl bg-gray-50 hover:bg-gray-100 border border-gray-200/80 flex items-center justify-between transition group"
                >
                  <div className="flex items-center gap-2.5">
                    <Phone className="w-4 h-4 text-emerald-600" />
                    <div>
                      <span className="font-bold text-gray-900 block">Phone Call</span>
                      <span className="text-xs text-gray-500 font-mono">
                        +251 95 472 4664
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-gray-400 group-hover:translate-x-0.5 transition" />
                </a>

                <a
                  href="https://t.me/fetandelivery"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-3 rounded-2xl bg-gray-50 hover:bg-gray-100 border border-gray-200/80 flex items-center justify-between transition group"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">✈️</span>
                    <div>
                      <span className="font-bold text-gray-900 block">Telegram Support</span>
                      <span className="text-xs text-gray-500">
                        @fetandelivery
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-gray-400 group-hover:translate-x-0.5 transition" />
                </a>
              </div>
            </div>
          </section>
        )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200/80 bg-white pt-6 pb-24 sm:pb-6 text-center text-xs text-gray-500">
        <div className="max-w-4xl mx-auto px-4 flex items-center justify-center">
          <p>© {new Date().getFullYear()} Fetan Delivery Service — AASTU Campus.</p>
        </div>
      </footer>
    </div>
  );
}
